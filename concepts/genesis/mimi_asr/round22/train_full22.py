"""Scalable 4-core Checkpointed Full-Corpus Trainer for MIMI R22 ("Heavyweight Pure-DSP Neural Slayer").

100% Pure DSP + Statistical Geometry:
  - Zero neural weights, zero hidden layers, zero ONNX, zero word dictionary.
  - Subcommands (each completes in 1–5 min on 4 cores):
      1. `extract-cache`: 4-core extraction of 44-dim CMVN+Motion+Physics features (+ multi-cond noisy views).
      2. `fit-lda`:       Context-Aware Generalized-Eigenvalue Fisher LDA (396 -> 64 dims) + Z projection.
      3. `fit-quad`:      Strictly-convex Multinomial Quadratic Classifiers (W_phase, W_phone, W_bound)
                          + compact sparse 5-gram PhoneLM5 -> saves `.mimi22` (~1.4-2.0 MB).
      4. `align`:         True 4-core non-blocking pure-DSP forced alignment via `mimi22_rust --align-file`.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import pickle
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from scipy.signal import lfilter

_R21_DIR = Path(__file__).resolve().parent.parent / "round21"
if str(_R21_DIR) not in sys.path:
    sys.path.insert(0, str(_R21_DIR))

from model21 import N_CLASSES, SHORT_PHONES, norm_phone, phone_class_id  # noqa: E402

from dsp22 import (  # noqa: E402
    C_FRAME,
    OFFSETS,
    SR,
    WIN_DIM,
    extract_r22_frontend,
    read_wav_16k,
    splice_context_window,
    splice_indexed_windows,
)
from lm22 import fit_phone_lm5  # noqa: E402
from model22 import (  # noqa: E402
    LDA_DIM,
    QUAD_ORDER,
    Mimi22Model,
    fit_context_lda,
    fit_quadratic_convex,
)

SPEECH_35_VOCAB = ["sil"] + sorted(
    "N a b by ch cl d e f g gy h hy i j k ky m my n ny o p py r ry s sh t ts u v w y z".split()
)


def fast_synth_noise(n_samples: int, kind: str, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    t = np.arange(n_samples, dtype=np.float64) / float(SR)
    if kind == "white":
        out = rng.standard_normal(n_samples)
    elif kind == "gust_motor":
        w = rng.standard_normal(n_samples)
        a = 0.95
        y = lfilter([1.0 - a], [1.0, -a], w)
        env = 0.5 + 0.5 * np.sin(2.0 * np.pi * (0.6 + 0.2 * (seed % 3)) * t + 0.3 * seed)
        motor = 0.35 * np.sin(2.0 * np.pi * 115.0 * t) + 0.20 * np.sin(2.0 * np.pi * 230.0 * t)
        out = y * (0.4 + 0.9 * env) + motor
    elif kind == "modulated_r17":
        w = rng.standard_normal(n_samples)
        f_mod = 2.5 + 0.7 * (seed % 7)
        env = 0.55 + 0.45 * np.sin(2.0 * np.pi * f_mod * t + 0.5 * seed)
        tone = 0.25 * np.sin(2.0 * np.pi * (450.0 + 70.0 * (seed % 5)) * t)
        out = w * env + tone
    else:
        raise ValueError(f"unknown noise kind: {kind}")
    rms = float(np.sqrt(np.mean(out * out) + 1e-12))
    return out / rms


def mix_snr(clean: np.ndarray, noise: np.ndarray, snr_db: float) -> np.ndarray:
    s_rms = float(np.sqrt(np.mean(clean * clean) + 1e-12))
    n_rms = float(np.sqrt(np.mean(noise * noise) + 1e-12))
    scale = (s_rms / max(1e-12, n_rms)) * (10.0 ** (-snr_db / 20.0))
    return np.clip(clean + scale * noise, -0.99, 0.99)


def load_manifest_rows(
    path: Path,
    fleurs_male_weight: float = 2.2,
    fleurs_female_weight: float = 1.4,
) -> list[dict]:
    base = path.parent
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        rec = json.loads(line)
        wpath = Path(rec["wav_path"])
        if not wpath.is_absolute():
            wpath = (base / wpath).resolve()
        sr_ref = float(rec.get("sample_rate", 48000))
        segs = []
        for ph in rec["phones"]:
            sym = norm_phone(str(ph["symbol"]))
            s = float(ph["start_sample"]) / sr_ref
            e = float(ph["end_sample"]) / sr_ref
            if e > s:
                segs.append((s, e, sym))
        if not segs:
            continue
        uid = str(rec.get("id", wpath.stem))
        gender = str(rec.get("gender", "JSUT"))
        if uid.startswith("fleurs_"):
            wt = fleurs_male_weight if gender == "MALE" else fleurs_female_weight
            src = "fleurs"
        else:
            wt = 1.0
            src = "jsut"
        rows.append({
            "id": uid,
            "wav_path": str(wpath),
            "segs": segs,
            "weight": wt,
            "source": src,
            "gender": gender,
        })
    return rows


def _worker_extract_r22(args_tuple: tuple) -> list[dict]:
    (idx, wav_path, segs, weight, p2i, canon_mu, canon_std, make_noisy, nkind, nsnr) = args_tuple
    out: list[dict] = []
    try:
        x16 = read_wav_16k(wav_path)
        fe = extract_r22_frontend(x16, canon_mu, canon_std)
        if not fe["has_speech"]:
            return out
        F = fe["feats_44"].astype(np.float16)
        T = F.shape[0]
        if T < 4:
            return out
        parsed = []
        for s_s, e_s, sym in segs:
            pi = p2i.get(sym)
            if pi is None:
                continue
            f0 = max(0, int(round(s_s * 100.0)))
            f1 = min(T, int(round(e_s * 100.0)))
            if f1 > f0:
                parsed.append((f0, f1, pi))
        if not parsed:
            return out
        out.append({
            "feats": F,
            "segs": parsed,
            "weight": float(weight),
            "is_noisy": False,
        })
        if make_noisy:
            w_mix = mix_snr(x16, fast_synth_noise(len(x16), nkind, 9000 + idx), nsnr)
            fe_n = extract_r22_frontend(w_mix, canon_mu, canon_std)
            if fe_n["has_speech"] and fe_n["feats_44"].shape[0] >= 4:
                Fn = fe_n["feats_44"].astype(np.float16)
                Tn = Fn.shape[0]
                segs_n = [(f0, min(f1, Tn), pi) for f0, f1, pi in parsed if f0 < Tn and min(f1, Tn) > f0]
                if segs_n:
                    out.append({
                        "feats": Fn,
                        "segs": segs_n,
                        "weight": float(0.45 * weight),
                        "is_noisy": True,
                    })
    except Exception:
        return out
    return out


def cmd_extract_cache(args: argparse.Namespace) -> None:
    t0 = time.perf_counter()
    c_npz = np.load(args.canon)
    canon_mu = c_npz["canon_mu"].astype(np.float64)
    canon_std = c_npz["canon_std"].astype(np.float64)
    rows = load_manifest_rows(
        args.train_jsonl,
        fleurs_male_weight=args.fleurs_male_weight,
        fleurs_female_weight=args.fleurs_female_weight,
    )
    vocab = SPEECH_35_VOCAB
    p2i = {p: i for i, p in enumerate(vocab)}
    n_tot = len(rows)

    kinds = ("gust_motor", "modulated_r17", "white")
    snrs = (0.0, 5.0, 10.0, 14.0)
    noisy_indices: set[int] = set()
    if args.noisy_cap > 0:
        scored = sorted(range(n_tot), key=lambda i: hashlib.sha256(f"mc22|{rows[i]['id']}".encode()).hexdigest())
        noisy_indices = set(scored[: min(args.noisy_cap, n_tot)])

    tasks = [
        (
            i, r["wav_path"], r["segs"], r["weight"], p2i, canon_mu, canon_std,
            i in noisy_indices,
            kinds[i % len(kinds)],
            snrs[(i // len(kinds)) % len(snrs)],
        )
        for i, r in enumerate(rows)
    ]
    print(f"[R22 Extract] {n_tot} clean + {len(noisy_indices)} noisy views from {args.train_jsonl.name}...", flush=True)
    items: list[dict] = []
    with ProcessPoolExecutor(max_workers=args.workers) as ex:
        for res_list in ex.map(_worker_extract_r22, tasks, chunksize=24):
            items.extend(res_list)

    n_clean = sum(1 for x in items if not x["is_noisy"])
    n_noisy = sum(1 for x in items if x["is_noisy"])
    args.out_cache.parent.mkdir(parents=True, exist_ok=True)
    with args.out_cache.open("wb") as fp:
        pickle.dump({"vocab": vocab, "items": items}, fp, protocol=pickle.HIGHEST_PROTOCOL)
    sz_mb = args.out_cache.stat().st_size / (1024.0 * 1024.0)
    print(
        f"[R22 Extract] Saved {args.out_cache} ({n_clean} clean + {n_noisy} noisy, {sz_mb:.1f} MB) "
        f"in {time.perf_counter()-t0:.1f}s",
        flush=True,
    )


def _label_frames_for_item(T: int, segs: list[tuple[int, int, int]]) -> tuple[np.ndarray, np.ndarray, np.ndarray, list[tuple[int, int, int]]]:
    y_st = np.ones(T, dtype=np.int16)  # sil state 1
    prev_p = np.zeros(T, dtype=np.int16)
    next_p = np.zeros(T, dtype=np.int16)
    bounds: list[tuple[int, int, int]] = []
    for idx_s, (f0, f1, pi) in enumerate(segs):
        L = f1 - f0
        if pi == 0 or L == 1:
            y_st[f0:f1] = pi * 3 + 1
        elif L == 2:
            y_st[f0] = pi * 3
            y_st[f0 + 1] = pi * 3 + 2
        else:
            c1 = f0 + L // 3
            c2 = f0 + (2 * L) // 3
            y_st[f0:c1] = pi * 3
            y_st[c1:c2] = pi * 3 + 1
            y_st[c2:f1] = pi * 3 + 2
        pp = segs[idx_s - 1][2] if idx_s > 0 else 0
        np_ = segs[idx_s + 1][2] if idx_s + 1 < len(segs) else 0
        prev_p[f0:f1] = pp
        next_p[f0:f1] = np_
        if idx_s > 0 and 0 < f0 < T:
            bounds.append((f0, pp, pi))
    return y_st, prev_p, next_p, bounds


def cmd_fit_all(args: argparse.Namespace) -> None:
    """Load caches, fit Context-Aware LDA (396->64), project frames, fit W_phase/W_phone/W_bound + 5-gram LM."""
    t_all = time.perf_counter()
    c_npz = np.load(args.canon)
    canon_mu = c_npz["canon_mu"].astype(np.float64)
    canon_std = c_npz["canon_std"].astype(np.float64)
    vocab = SPEECH_35_VOCAB
    P = len(vocab)
    p_cls = [phone_class_id(s) for s in vocab]

    items: list[dict] = []
    for cp in args.caches:
        with cp.open("rb") as fp:
            blob = pickle.load(fp)
        items.extend(blob["items"])
    print(f"[Load] {len(items)} cached utterance views loaded in {time.perf_counter()-t_all:.1f}s", flush=True)

    # Concatenate all frames into a single contiguous float32 array for fast zero-copy window slicing
    t_cat = time.perf_counter()
    tot_frames = sum(it["feats"].shape[0] for it in items)
    all_F = np.empty((tot_frames, C_FRAME), dtype=np.float32)
    all_y = np.empty(tot_frames, dtype=np.int16)
    all_prev = np.empty(tot_frames, dtype=np.int16)
    all_next = np.empty(tot_frames, dtype=np.int16)
    all_w = np.empty(tot_frames, dtype=np.float32)
    utt_ends = np.zeros(len(items) + 1, dtype=np.int64)

    dur_lists: list[list[int]] = [[] for _ in range(P)]
    lm_seqs: list[list[int]] = []
    lm_weights: list[float] = []
    bound_gids: list[int] = []
    bound_y: list[int] = []
    bound_w: list[float] = []

    off = 0
    for i_u, it in enumerate(items):
        F = it["feats"]
        T = F.shape[0]
        segs = it["segs"]
        wt = float(it["weight"])
        all_F[off : off + T] = F.astype(np.float32)
        y_st, pp, np_, bnds = _label_frames_for_item(T, segs)
        all_y[off : off + T] = y_st
        all_prev[off : off + T] = pp
        all_next[off : off + T] = np_
        all_w[off : off + T] = wt

        if not it["is_noisy"]:
            seq_p: list[int] = []
            for idx_s, (f0, f1, pi) in enumerate(segs):
                if pi == 0 and 0 < idx_s < len(segs) - 1 and (f1 - f0) < 8:
                    continue
                seq_p.append(pi)
            lm_seqs.append(seq_p)
            lm_weights.append(wt)
            for f0, f1, pi in segs:
                dur_lists[pi].append(f1 - f0)
        for f0, prev_pi, cur_pi in bnds:
            bound_gids.append(off + f0)
            bound_y.append(p_cls[prev_pi] * N_CLASSES + p_cls[cur_pi])
            bound_w.append(wt)

        off += T
        utt_ends[i_u + 1] = off

    # Free raw list immediately
    del items
    print(
        f"[Assemble] {tot_frames:,} total frames, {len(bound_gids):,} boundaries, "
        f"{len(lm_seqs):,} clean LM seqs in {time.perf_counter()-t_cat:.1f}s",
        flush=True,
    )

    # 1. Context-Aware Fisher LDA (396 -> 64) on balanced sample
    t_lda = time.perf_counter()
    rng = np.random.default_rng(2201)
    # Down-weight silence frames (state // 3 == 0) to 0.20x so speech phones dominate LDA & QMLR
    samp_prob = all_w.astype(np.float64) * np.where((all_y // 3) == 0, 0.20, 1.0)
    samp_prob /= samp_prob.sum()

    n_lda = min(args.lda_frames, tot_frames)
    lda_ids = np.sort(rng.choice(tot_frames, size=n_lda, replace=False, p=samp_prob))
    X_lda = splice_indexed_windows(all_F, utt_ends, lda_ids, OFFSETS)
    center, A = fit_context_lda(
        X_lda,
        all_y[lda_ids],
        all_prev[lda_ids],
        all_next[lda_ids],
        n_states=3 * P,
        lda_dim=LDA_DIM,
    )
    del X_lda
    print(f"[LDA] Context-Aware Fisher LDA (396 -> {LDA_DIM}) fitted on {n_lda:,} frames in {time.perf_counter()-t_lda:.1f}s", flush=True)

    # 2. Project stratified training frames for strictly convex W_phase & W_phone
    t_proj = time.perf_counter()
    n_tr = min(args.train_frames, tot_frames)
    tr_ids = np.sort(rng.choice(tot_frames, size=n_tr, replace=False, p=samp_prob))
    Z_tr = np.empty((n_tr, LDA_DIM), dtype=np.float32)
    BLK = 16384
    for i in range(0, n_tr, BLK):
        sl = slice(i, min(i + BLK, n_tr))
        Xw = splice_indexed_windows(all_F, utt_ends, tr_ids[sl], OFFSETS)
        Z_tr[sl] = (Xw - center[None, :]) @ A
    y_st_tr = all_y[tr_ids].astype(np.int32)
    w_tr = all_w[tr_ids]

    # Project boundary transition frames for discriminative W_bound
    b_gids = np.asarray(bound_gids, dtype=np.int64)
    b_y_arr = np.asarray(bound_y, dtype=np.int32)
    b_w_arr = np.asarray(bound_w, dtype=np.float32)
    if len(b_gids) > args.bound_frames:
        b_pick = np.sort(rng.choice(len(b_gids), size=args.bound_frames, replace=False))
        b_gids = b_gids[b_pick]
        b_y_arr = b_y_arr[b_pick]
        b_w_arr = b_w_arr[b_pick]
    Z_bnd = np.empty((len(b_gids), LDA_DIM), dtype=np.float32)
    for i in range(0, len(b_gids), BLK):
        sl = slice(i, min(i + BLK, len(b_gids)))
        Xw = splice_indexed_windows(all_F, utt_ends, b_gids[sl], OFFSETS)
        Z_bnd[sl] = (Xw - center[None, :]) @ A

    # Free all_F before Adam training!
    del all_F, all_y, all_prev, all_next, all_w, samp_prob
    print(f"[Project] Projected {n_tr:,} acoustic + {len(Z_bnd):,} boundary frames in {time.perf_counter()-t_proj:.1f}s", flush=True)

    # 3. Fit strictly convex quadratic classifiers (zero hidden layers!)
    t_q = time.perf_counter()
    W_phase, lp_phase = fit_quadratic_convex(
        Z_tr, y_st_tr, 3 * P,
        sample_weights=w_tr, order=QUAD_ORDER,
        epochs=args.epochs, batch_size=args.batch_size,
        lr=args.lr, l2_penalty=args.l2, balancing=0.20,
        seed=22011, label_name="W_phase(108)",
    )
    W_phone, lp_phone = fit_quadratic_convex(
        Z_tr, y_st_tr // 3, P,
        sample_weights=w_tr, order=QUAD_ORDER,
        epochs=args.epochs, batch_size=args.batch_size,
        lr=args.lr, l2_penalty=args.l2, balancing=0.20,
        seed=22022, label_name="W_phone(36)",
    )
    W_bound, lp_bound = fit_quadratic_convex(
        Z_bnd, b_y_arr, N_CLASSES * N_CLASSES,
        sample_weights=b_w_arr, order=QUAD_ORDER,
        epochs=max(6, args.epochs - 1), batch_size=2048,
        lr=args.lr, l2_penalty=args.l2 * 1.5, balancing=0.18,
        seed=22033, label_name="W_bound(100)",
    )
    print(f"[Quad] All 3 convex quadratic tables fitted in {time.perf_counter()-t_q:.1f}s", flush=True)

    # 4. Fit durations + compact sparse 5-gram phone suffix automaton (zero word dictionary!)
    t_lm = time.perf_counter()
    dur_mu = np.zeros(P, dtype=np.float64)
    dur_sd = np.full(P, 0.55, dtype=np.float64)
    dur_min = np.full(P, 3, dtype=np.int32)
    dur_max = np.full(P, 28, dtype=np.int32)
    for pi, p in enumerate(vocab):
        if pi == 0:
            dur_mu[0], dur_sd[0], dur_min[0], dur_max[0] = math.log(12.0), 1.2, 2, 60
        else:
            d = np.array(dur_lists[pi], dtype=np.float64) if dur_lists[pi] else np.array([7.0])
            ld_v = np.log(np.maximum(1.0, d))
            dur_mu[pi] = float(ld_v.mean())
            dur_sd[pi] = float(max(0.30, min(0.85, ld_v.std() + 0.12)))
            dur_min[pi] = 2 if p in SHORT_PHONES else 3
            dur_max[pi] = int(max(18, min(32, int(np.percentile(d, 98)) + 4)))

    lm = fit_phone_lm5(
        lm_seqs, P,
        depth=5,
        min_count_3=args.lm_min3,
        min_count_4=args.lm_min4,
        min_count_5=args.lm_min5,
        discount=0.80,
        seq_weights=lm_weights,
    )
    print(
        f"[LM5] Fitted sparse 5-gram automaton: states={lm.n_states:,}, "
        f"trans={len(lm.trans_p):,}, child={len(lm.child_p):,}, "
        f"lm_kb={len(lm.to_bytes())/1024.0:.1f} KB ({time.perf_counter()-t_lm:.1f}s)",
        flush=True,
    )

    model = Mimi22Model(
        vocab=vocab,
        canon_mu=canon_mu,
        canon_std=canon_std,
        center=center,
        A=A,
        W_phase=W_phase,
        lp_phase=lp_phase,
        W_phone=W_phone,
        lp_phone=lp_phone,
        W_bound=W_bound,
        lp_bound=lp_bound,
        dur_mu=dur_mu,
        dur_sd=dur_sd,
        dur_min=dur_min,
        dur_max=dur_max,
        lm=lm,
    )
    sz = model.save_mimi22(args.out_model)
    print(
        f"[SAVED] {args.out_model} ({sz:,} B = {sz/1024.0:.1f} KB = {sz/1024.0/1024.0:.2f} MB) "
        f"total={time.perf_counter()-t_all:.1f}s",
        flush=True,
    )


def cmd_align(args: argparse.Namespace) -> None:
    """True 4-core non-blocking pure-DSP forced alignment via `mimi22_rust --align-file`."""
    t0 = time.perf_counter()
    records = [json.loads(l) for l in args.in_jsonl.read_text(encoding="utf-8").splitlines() if l.strip()]
    n = len(records)
    k = max(1, min(args.workers, n))
    chunk = (n + k - 1) // k

    with tempfile.TemporaryDirectory() as td:
        td_p = Path(td)
        procs, out_files = [], []
        for ci, i in enumerate(range(0, n, chunk)):
            sub = records[i : i + chunk]
            tsv = td_p / f"al_{ci}.tsv"
            tsv.write_text("\n".join(f"{r['wav_path']}\t{' '.join(r['ref'])}" for r in sub) + "\n", encoding="utf-8")
            of = td_p / f"al_out_{ci}.jsonl"
            out_files.append(of)
            fp = of.open("w", encoding="utf-8")
            cmd = [str(args.rust_bin), str(args.model)] + list(args.extra_flag) + [f"--align-file={tsv}"]
            procs.append((subprocess.Popen(cmd, stdout=fp, stderr=subprocess.PIPE, text=True), fp))

        for p, fp in procs:
            _, stderr = p.communicate()
            fp.close()
            if p.returncode != 0:
                raise RuntimeError(f"mimi22_rust --align-file failed ({p.returncode}): {stderr[:300]}")

        results = []
        for of in out_files:
            for ln in of.read_text(encoding="utf-8").splitlines():
                if ln.strip():
                    results.append(json.loads(ln))

    assert len(results) == n
    aligned_rows = []
    n_fail = 0
    genders: dict[str, int] = {}
    for rec, res in zip(records, results):
        if res.get("guard") != "ok" or not res.get("segments"):
            n_fail += 1
            continue
        segs = res["segments"]
        if [s[0] for s in segs if s[0] != "sil"] != rec["ref"]:
            n_fail += 1
            continue
        phones_rec = [
            {"symbol": str(sym), "start_sample": int(a) * 160, "end_sample": int(b) * 160}
            for sym, a, b in segs
            if int(b) > int(a)
        ]
        g = rec.get("gender", "UNKNOWN")
        aligned_rows.append({
            "id": rec["id"],
            "wav_path": rec["wav_path"],
            "sample_rate": 16000,
            "gender": g,
            "lambda": float(res.get("lambda", 1.0)),
            "phones": phones_rec,
            "ref": rec["ref"],
        })
        genders[g] = genders.get(g, 0) + 1

    args.out_jsonl.parent.mkdir(parents=True, exist_ok=True)
    args.out_jsonl.write_text(
        "\n".join(json.dumps(r, ensure_ascii=False) for r in aligned_rows) + "\n",
        encoding="utf-8",
    )
    print(
        f"[R22 pure-DSP align] input={n}, aligned={len(aligned_rows)}, failed={n_fail}, "
        f"genders={genders}, elapsed={time.perf_counter()-t0:.1f}s",
        flush=True,
    )


def cmd_fit_lda(args: argparse.Namespace) -> None:
    """Step A (~35s): Fit Context-Aware Fisher LDA, project acoustic/boundary frames, fit durations + LM5."""
    t_all = time.perf_counter()
    c_npz = np.load(args.canon)
    canon_mu = c_npz["canon_mu"].astype(np.float64)
    canon_std = c_npz["canon_std"].astype(np.float64)
    vocab = SPEECH_35_VOCAB
    P = len(vocab)
    p_cls = [phone_class_id(s) for s in vocab]

    items: list[dict] = []
    for cp in args.caches:
        with cp.open("rb") as fp:
            blob = pickle.load(fp)
        items.extend(blob["items"])
    tot_frames = sum(it["feats"].shape[0] for it in items)
    all_F = np.empty((tot_frames, C_FRAME), dtype=np.float32)
    all_y = np.empty(tot_frames, dtype=np.int16)
    all_prev = np.empty(tot_frames, dtype=np.int16)
    all_next = np.empty(tot_frames, dtype=np.int16)
    all_w = np.empty(tot_frames, dtype=np.float32)
    utt_ends = np.zeros(len(items) + 1, dtype=np.int64)

    dur_lists: list[list[int]] = [[] for _ in range(P)]
    lm_seqs: list[list[int]] = []
    lm_weights: list[float] = []
    bound_gids: list[int] = []
    bound_y: list[int] = []
    bound_w: list[float] = []

    off = 0
    for i_u, it in enumerate(items):
        F = it["feats"]
        T = F.shape[0]
        segs = it["segs"]
        wt = float(it["weight"])
        all_F[off : off + T] = F.astype(np.float32)
        y_st, pp, np_, bnds = _label_frames_for_item(T, segs)
        all_y[off : off + T] = y_st
        all_prev[off : off + T] = pp
        all_next[off : off + T] = np_
        all_w[off : off + T] = wt
        if not it["is_noisy"]:
            seq_p: list[int] = []
            for idx_s, (f0, f1, pi) in enumerate(segs):
                if pi == 0 and 0 < idx_s < len(segs) - 1 and (f1 - f0) < 8:
                    continue
                seq_p.append(pi)
            lm_seqs.append(seq_p)
            lm_weights.append(wt)
            for f0, f1, pi in segs:
                dur_lists[pi].append(f1 - f0)
        for f0, prev_pi, cur_pi in bnds:
            bound_gids.append(off + f0)
            bound_y.append(p_cls[prev_pi] * N_CLASSES + p_cls[cur_pi])
            bound_w.append(wt)
        off += T
        utt_ends[i_u + 1] = off
    del items

    rng = np.random.default_rng(2201)
    samp_prob = all_w.astype(np.float64) * np.where((all_y // 3) == 0, 0.20, 1.0)
    samp_prob /= samp_prob.sum()

    n_lda = min(args.lda_frames, tot_frames)
    lda_ids = np.sort(rng.choice(tot_frames, size=n_lda, replace=False, p=samp_prob))
    X_lda = splice_indexed_windows(all_F, utt_ends, lda_ids, OFFSETS)
    center, A = fit_context_lda(
        X_lda, all_y[lda_ids], all_prev[lda_ids], all_next[lda_ids], n_states=3 * P, lda_dim=LDA_DIM
    )
    del X_lda

    n_tr = min(args.train_frames, tot_frames)
    tr_ids = np.sort(rng.choice(tot_frames, size=n_tr, replace=False, p=samp_prob))
    Z_tr = np.empty((n_tr, LDA_DIM), dtype=np.float32)
    BLK = 16384
    for i in range(0, n_tr, BLK):
        sl = slice(i, min(i + BLK, n_tr))
        Z_tr[sl] = (splice_indexed_windows(all_F, utt_ends, tr_ids[sl], OFFSETS) - center[None, :]) @ A
    y_st_tr = all_y[tr_ids].astype(np.int32)
    w_tr = all_w[tr_ids]

    b_gids = np.asarray(bound_gids, dtype=np.int64)
    b_y_arr = np.asarray(bound_y, dtype=np.int32)
    b_w_arr = np.asarray(bound_w, dtype=np.float32)
    if len(b_gids) > args.bound_frames:
        b_pick = np.sort(rng.choice(len(b_gids), size=args.bound_frames, replace=False))
        b_gids, b_y_arr, b_w_arr = b_gids[b_pick], b_y_arr[b_pick], b_w_arr[b_pick]
    Z_bnd = np.empty((len(b_gids), LDA_DIM), dtype=np.float32)
    for i in range(0, len(b_gids), BLK):
        sl = slice(i, min(i + BLK, len(b_gids)))
        Z_bnd[sl] = (splice_indexed_windows(all_F, utt_ends, b_gids[sl], OFFSETS) - center[None, :]) @ A
    del all_F, all_y, all_prev, all_next, all_w, samp_prob

    dur_mu = np.zeros(P, dtype=np.float64)
    dur_sd = np.full(P, 0.55, dtype=np.float64)
    dur_min = np.full(P, 3, dtype=np.int32)
    dur_max = np.full(P, 28, dtype=np.int32)
    for pi, p in enumerate(vocab):
        if pi == 0:
            dur_mu[0], dur_sd[0], dur_min[0], dur_max[0] = math.log(12.0), 1.2, 2, 60
        else:
            d = np.array(dur_lists[pi], dtype=np.float64) if dur_lists[pi] else np.array([7.0])
            ld_v = np.log(np.maximum(1.0, d))
            dur_mu[pi] = float(ld_v.mean())
            dur_sd[pi] = float(max(0.30, min(0.85, ld_v.std() + 0.12)))
            dur_min[pi] = 2 if p in SHORT_PHONES else 3
            dur_max[pi] = int(max(18, min(32, int(np.percentile(d, 98)) + 4)))

    lm = fit_phone_lm5(
        lm_seqs, P, depth=5,
        min_count_3=args.lm_min3, min_count_4=args.lm_min4, min_count_5=args.lm_min5,
        discount=0.80, seq_weights=lm_weights,
    )
    lm_bytes = lm.to_bytes()
    args.out_dir.mkdir(parents=True, exist_ok=True)
    np.savez(
        args.out_dir / "lda_proj.npz",
        canon_mu=canon_mu, canon_std=canon_std, center=center, A=A,
        Z_tr=Z_tr, y_st_tr=y_st_tr, w_tr=w_tr,
        Z_bnd=Z_bnd, b_y_arr=b_y_arr, b_w_arr=b_w_arr,
        dur_mu=dur_mu, dur_sd=dur_sd, dur_min=dur_min, dur_max=dur_max,
    )
    (args.out_dir / "lm5.bin").write_bytes(lm_bytes)
    print(
        f"[fit-lda] Saved {args.out_dir} (LDA 396->{LDA_DIM}, Z_tr={len(Z_tr):,}, Z_bnd={len(Z_bnd):,}, "
        f"LM5={lm.n_states:,} states / {len(lm_bytes)/1024.0:.1f} KB) in {time.perf_counter()-t_all:.1f}s",
        flush=True,
    )


def cmd_fit_head(args: argparse.Namespace) -> None:
    """Step B/C: Fit one or more convex quadratic heads from `lda_proj.npz`."""
    t0 = time.perf_counter()
    P = len(SPEECH_35_VOCAB)
    blob = np.load(args.work_dir / "lda_proj.npz")
    if args.head == "phase":
        W, lp = fit_quadratic_convex(
            blob["Z_tr"], blob["y_st_tr"], 3 * P,
            sample_weights=blob["w_tr"], order=QUAD_ORDER,
            epochs=args.epochs, batch_size=args.batch_size,
            lr=args.lr, l2_penalty=args.l2, balancing=0.20,
            seed=22011, label_name=f"W_phase({3*P})",
        )
        np.savez(args.work_dir / "w_phase.npz", W=W, lp=lp)
    elif args.head == "phone":
        W, lp = fit_quadratic_convex(
            blob["Z_tr"], blob["y_st_tr"] // 3, P,
            sample_weights=blob["w_tr"], order=QUAD_ORDER,
            epochs=args.epochs, batch_size=args.batch_size,
            lr=args.lr, l2_penalty=args.l2, balancing=0.20,
            seed=22022, label_name=f"W_phone({P})",
        )
        np.savez(args.work_dir / "w_phone.npz", W=W, lp=lp)
    elif args.head == "bound":
        W, lp = fit_quadratic_convex(
            blob["Z_bnd"], blob["b_y_arr"], N_CLASSES * N_CLASSES,
            sample_weights=blob["b_w_arr"], order=QUAD_ORDER,
            epochs=args.epochs, batch_size=2048,
            lr=args.lr, l2_penalty=args.l2 * 1.5, balancing=0.18,
            seed=22033, label_name="W_bound(100)",
        )
        np.savez(args.work_dir / "w_bound.npz", W=W, lp=lp)
    print(f"[fit-head:{args.head}] Done in {time.perf_counter()-t0:.1f}s", flush=True)


def cmd_assemble(args: argparse.Namespace) -> None:
    """Step D: Assemble final `.mimi22` binary from checkpointed LDA + heads + LM5."""
    from lm22 import PhoneLM5

    blob = np.load(args.work_dir / "lda_proj.npz")
    ph = np.load(args.work_dir / "w_phase.npz")
    pn = np.load(args.work_dir / "w_phone.npz")
    bd = np.load(args.work_dir / "w_bound.npz")
    lm, _ = PhoneLM5.from_bytes((args.work_dir / "lm5.bin").read_bytes(), 0)
    model = Mimi22Model(
        vocab=SPEECH_35_VOCAB,
        canon_mu=blob["canon_mu"],
        canon_std=blob["canon_std"],
        center=blob["center"],
        A=blob["A"],
        W_phase=ph["W"],
        lp_phase=ph["lp"],
        W_phone=pn["W"],
        lp_phone=pn["lp"],
        W_bound=bd["W"],
        lp_bound=bd["lp"],
        dur_mu=blob["dur_mu"],
        dur_sd=blob["dur_sd"],
        dur_min=blob["dur_min"],
        dur_max=blob["dur_max"],
        lm=lm,
    )
    sz = model.save_mimi22(args.out_model)
    print(
        f"[ASSEMBLED] {args.out_model} ({sz:,} B = {sz/1024.0:.1f} KB = {sz/1024.0/1024.0:.3f} MB)",
        flush=True,
    )


def main() -> None:
    os.umask(0o077)
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_ec = sub.add_parser("extract-cache")
    p_ec.add_argument("--canon", type=Path, required=True)
    p_ec.add_argument("--train-jsonl", type=Path, required=True)
    p_ec.add_argument("--out-cache", type=Path, required=True)
    p_ec.add_argument("--noisy-cap", type=int, default=1200)
    p_ec.add_argument("--fleurs-male-weight", type=float, default=2.2)
    p_ec.add_argument("--fleurs-female-weight", type=float, default=1.4)
    p_ec.add_argument("--workers", type=int, default=4)

    p_fit = sub.add_parser("fit")
    p_fit.add_argument("--canon", type=Path, required=True)
    p_fit.add_argument("--caches", type=Path, nargs="+", required=True)
    p_fit.add_argument("--out-model", type=Path, required=True)
    p_fit.add_argument("--lda-frames", type=int, default=240000)
    p_fit.add_argument("--train-frames", type=int, default=1800000)
    p_fit.add_argument("--bound-frames", type=int, default=400000)
    p_fit.add_argument("--epochs", type=int, default=8)
    p_fit.add_argument("--batch-size", type=int, default=4096)
    p_fit.add_argument("--lr", type=float, default=0.007)
    p_fit.add_argument("--l2", type=float, default=7e-5)
    p_fit.add_argument("--lm-min3", type=int, default=2)
    p_fit.add_argument("--lm-min4", type=int, default=3)
    p_fit.add_argument("--lm-min5", type=int, default=4)

    p_fl = sub.add_parser("fit-lda")
    p_fl.add_argument("--canon", type=Path, required=True)
    p_fl.add_argument("--caches", type=Path, nargs="+", required=True)
    p_fl.add_argument("--out-dir", type=Path, required=True)
    p_fl.add_argument("--lda-frames", type=int, default=300000)
    p_fl.add_argument("--train-frames", type=int, default=2000000)
    p_fl.add_argument("--bound-frames", type=int, default=420000)
    p_fl.add_argument("--lm-min3", type=int, default=2)
    p_fl.add_argument("--lm-min4", type=int, default=2)
    p_fl.add_argument("--lm-min5", type=int, default=3)

    p_fh = sub.add_parser("fit-head")
    p_fh.add_argument("--work-dir", type=Path, required=True)
    p_fh.add_argument("--head", choices=["phase", "phone", "bound"], required=True)
    p_fh.add_argument("--epochs", type=int, default=9)
    p_fh.add_argument("--batch-size", type=int, default=4096)
    p_fh.add_argument("--lr", type=float, default=0.008)
    p_fh.add_argument("--l2", type=float, default=5e-5)

    p_as = sub.add_parser("assemble")
    p_as.add_argument("--work-dir", type=Path, required=True)
    p_as.add_argument("--out-model", type=Path, required=True)

    p_al = sub.add_parser("align")
    p_al.add_argument("--rust-bin", type=Path, required=True)
    p_al.add_argument("--model", type=Path, required=True)
    p_al.add_argument("--in-jsonl", type=Path, required=True)
    p_al.add_argument("--out-jsonl", type=Path, required=True)
    p_al.add_argument("--workers", type=int, default=4)
    p_al.add_argument("--extra-flag", action="append", default=[])

    args = ap.parse_args()
    if args.cmd == "extract-cache":
        cmd_extract_cache(args)
    elif args.cmd == "fit":
        cmd_fit_all(args)
    elif args.cmd == "fit-lda":
        cmd_fit_lda(args)
    elif args.cmd == "fit-head":
        cmd_fit_head(args)
    elif args.cmd == "assemble":
        cmd_assemble(args)
    elif args.cmd == "align":
        cmd_align(args)


if __name__ == "__main__":
    main()
