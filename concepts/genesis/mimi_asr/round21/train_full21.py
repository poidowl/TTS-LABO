"""Scalable 4-core + Rust-accelerated Full-Corpus Trainer for MIMI R21/R22.

100% Pure DSP + Statistical Geometry:
  - Zero neural weights, zero ONNX, zero word dictionary in training, forced
    alignment, or inference.
  - Modular checkpointed pipeline (every subcommand finishes in 1–5 min on 4 cores):
      1. `fit-canon`:     Pass 1 — 2-iter alternating VesselOp canonical vowel template.
      2. `extract-cache`: Pass 2a — 4-core canonicalization + multi-condition noisy views.
      3. `train-cached`:  Pass 2b (K=3 + 51D Locus MLE) -> Pass 3 (fast float32 4-core
                          Multi-Cond Seg-bMMI) -> Pass 4 (4-core Rust Seq-Viterbi-bMMI).
      4. `align`:         Pure-DSP constrained segmental HSMM forced alignment via
                          `mimi21_rust --align-file` (zero neural teacher!).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import multiprocessing
import os
import pickle
import subprocess
import tempfile
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from scipy.signal import lfilter

from dsp21 import FEAT_DIM, N_MELS, SR, assemble_features, extract_raw_frames, read_wav_16k
from model21 import (
    K_SUB,
    LOCUS_DIM,
    N_CLASSES,
    RANK,
    SHORT_PHONES,
    Mimi21Model,
    extract_boundary_locus_51,
    norm_phone,
    phone_class_id,
)
from noise21 import analyze_noise_and_speech
from vessel_norm21 import estimate_and_apply_vessel_inv, fit_canonical_vowel_template_iter2

SPEECH_35_VOCAB = ["sil"] + sorted(
    "N a b by ch cl d e f g gy h hy i j k ky m my n ny o p py r ry s sh t ts u v w y z".split()
)


def fast_synth_noise(n_samples: int, kind: str, seed: int) -> np.ndarray:
    """Fast vectorized noise synthesis matching `_synth_train_noise` physics."""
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


def load_training_manifests(
    paths: list[Path],
    fleurs_male_weight: float = 2.5,
    fleurs_female_weight: float = 1.5,
) -> list[dict]:
    """Load one or more JSONL manifests with timestamped `phones` segments."""
    rows: list[dict] = []
    for path in paths:
        base = path.parent
        for line in path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            rec = json.loads(line)
            wpath = Path(rec["wav_path"])
            if not wpath.is_absolute():
                wpath = (base / wpath).resolve()
            sr_ref = float(rec.get("sample_rate", 48000))
            segs: list[tuple[float, float, str]] = []
            for ph in rec["phones"]:
                sym = norm_phone(str(ph["symbol"]))
                s = float(ph["start_sample"]) / sr_ref
                e = float(ph["end_sample"]) / sr_ref
                if e > s:
                    segs.append((s, e, sym))
            if not segs:
                continue
            gender = str(rec.get("gender", "JSUT"))
            uid = str(rec.get("id", wpath.stem))
            if uid.startswith("fleurs_"):
                wt = fleurs_male_weight if gender == "MALE" else fleurs_female_weight
                source = "fleurs"
            else:
                wt = 1.0
                source = "jsut"
            rows.append({
                "id": uid,
                "wav_path": str(wpath),
                "segs": segs,
                "weight": wt,
                "source": source,
                "gender": gender,
            })
    return rows


# ---------------------------------------------------------------------------
# Ultra-fast float32 scoring cache (precomputed once per Pass-3/4 epoch)
# ---------------------------------------------------------------------------

def _precompute_scorer_f32(model: Mimi21Model) -> dict:
    """Precompute float32 factorized matrices matching Rust's fast clean/noisy paths."""
    P = len(model.vocab)
    S = P * 3
    dp = model.diag_prec.reshape(S, FEAT_DIM).astype(np.float32)       # [S, D]
    mu = model.mean.reshape(S, K_SUB, FEAT_DIM).astype(np.float32)     # [S, K, D]
    mn = model.mix_nll.reshape(S, K_SUB).astype(np.float32)            # [S, K]
    ld = model.log_det.reshape(S).astype(np.float32)                   # [S]
    U = model.U.reshape(S, RANK, FEAT_DIM).astype(np.float32)          # [S, R, D]

    dp_mu = dp[:, None, :] * mu                                         # [S, K, D]
    dp_mu2 = dp_mu * mu                                                 # [S, K, D]
    mu_d_mu = np.sum(dp_mu2, axis=2)                                    # [S, K]
    u_mu = np.einsum("srd,skd->skr", U, mu)                             # [S, K, R]

    # Flattened matrices for single-BLAS sgemm per utterance
    return {
        "P": P,
        "S": S,
        "dp_T": np.ascontiguousarray(dp.T),                             # [D, S]
        "dp_mu_T": np.ascontiguousarray(dp_mu.reshape(S * K_SUB, FEAT_DIM).T),  # [D, S*K]
        "dp_mu2_T": np.ascontiguousarray(dp_mu2.reshape(S * K_SUB, FEAT_DIM).T),
        "mu_d_mu": mu_d_mu,                                             # [S, K]
        "mn": mn,                                                       # [S, K]
        "ld_half": 0.5 * ld,                                            # [S]
        "U_T": np.ascontiguousarray(U.reshape(S * RANK, FEAT_DIM).T),   # [D, S*R]
        "u_mu": u_mu,                                                   # [S, K, R]
        "U": U,                                                         # [S, R, D]
        "mu": mu,                                                       # [S, K, D]
    }


def _score_frames_fast_f32(sc: dict, F32: np.ndarray, W32: np.ndarray | None) -> tuple[np.ndarray, np.ndarray]:
    """Exact Shared-Precision K=3 + Rank-4 frame NLL in float32 (4-5x faster than float64)."""
    T = F32.shape[0]
    P = sc["P"]
    S = sc["S"]
    if W32 is None:
        # Clean fast path: single BLAS matmul per term, zero weight multiplies!
        base_x2 = (F32 * F32) @ sc["dp_T"]                              # [T, S]
        lin = (F32 @ sc["dp_mu_T"]).reshape(T, S, K_SUB)                # [T, S, K]
        quad = base_x2[:, :, None] - 2.0 * lin + sc["mu_d_mu"][None, :, :]
        ux = (F32 @ sc["U_T"]).reshape(T, S, RANK)                      # [T, S, R]
        diff_u = ux[:, :, None, :] - sc["u_mu"][None, :, :, :]          # [T, S, K, R]
        quad += np.sum(diff_u * diff_u, axis=3)
        comp = 0.5 * quad + sc["mn"][None, :, :]                        # [T, S, K]
        mn = np.min(comp, axis=2)                                       # [T, S]
        best_k = np.argmin(comp, axis=2).astype(np.int32)
        lse = mn - np.log(np.sum(np.exp(mn[:, :, None] - comp), axis=2))
        nll = lse + sc["ld_half"][None, :]
        return nll.reshape(T, P, 3), best_k.reshape(T, P, 3)

    # Noisy missing-feature path: W^(1/2) Sigma^-1 W^(1/2)
    wx = W32 * F32
    base_x2 = (wx * F32) @ sc["dp_T"]                                   # [T, S]
    lin = (wx @ sc["dp_mu_T"]).reshape(T, S, K_SUB)
    c_mu2 = (W32 @ sc["dp_mu2_T"]).reshape(T, S, K_SUB)
    quad = base_x2[:, :, None] - 2.0 * lin + c_mu2

    sw = np.sqrt(W32)
    swx = sw * F32
    ux = (swx @ sc["U_T"]).reshape(T, S, RANK)                          # [T, S, R]
    U = sc["U"]                                                         # [S, R, D]
    mu = sc["mu"]                                                       # [S, K, D]
    for k in range(K_SUB):
        # [S, R, D] * [S, 1, D] -> [S*R, D]
        um_T = (U * mu[:, k : k + 1, :]).reshape(S * RANK, FEAT_DIM).T
        proj = ux - (sw @ um_T).reshape(T, S, RANK)
        quad[:, :, k] += np.sum(proj * proj, axis=2)

    comp = 0.5 * quad + sc["mn"][None, :, :]
    mn = np.min(comp, axis=2)
    best_k = np.argmin(comp, axis=2).astype(np.int32)
    lse = mn - np.log(np.sum(np.exp(mn[:, :, None] - comp), axis=2))
    w_mean = np.mean(W32, axis=1)                                       # [T]
    nll = lse + w_mean[:, None] * sc["ld_half"][None, :]
    return nll.reshape(T, P, 3), best_k.reshape(T, P, 3)


# ---------------------------------------------------------------------------
# Worker functions
# ---------------------------------------------------------------------------

def _worker_vowel_frames(item: tuple[str, list[tuple[float, float, str]]]) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray] | None:
    wav_path, segs = item
    try:
        x16 = read_wav_16k(wav_path)
        raw = extract_raw_frames(x16)
        T = raw["mel"].shape[0]
        if T < 4:
            return None
        vmask = np.zeros(T, dtype=bool)
        for s_s, e_s, sym in segs:
            if sym in ("a", "i", "u", "e", "o"):
                f0 = max(0, int(round(s_s * 100.0)))
                f1 = min(T, int(round(e_s * 100.0)))
                if f1 > f0:
                    vmask[f0:f1] = True
        if int(np.sum(vmask)) < 4:
            return None
        return (
            raw["mel"][vmask].astype(np.float32),
            raw["log_rms"][vmask].astype(np.float32),
            raw["harm"][vmask].astype(np.float32),
            np.ones(int(np.sum(vmask)), dtype=bool),
        )
    except Exception:
        return None


def _worker_canonicalize(args_tuple: tuple) -> dict | None:
    (idx, wav_path, segs, weight, p2i, vocab, canon_mu, canon_std, make_noisy, noise_kind, noise_snr) = args_tuple
    try:
        x16 = read_wav_16k(wav_path)
        raw = extract_raw_frames(x16)
        ns = analyze_noise_and_speech(
            raw["mel"], raw["mel_comb"], raw["log_rms"], raw["harm"], raw["zcr"], raw["flux"], raw["burst"],
            enabled=True,
        )
        mel_c, _ = estimate_and_apply_vessel_inv(
            ns["mel_clean"], raw["log_rms"], raw["harm"], canon_mu, canon_std,
            speech_mask=ns["speech_mask"], enabled=True,
        )
        feats = assemble_features(
            mel_c, raw["log_rms"], raw["harm"], raw["zcr"], raw["flux"], raw["burst"],
            speech_mask=ns["speech_mask"],
        )
        locus = extract_boundary_locus_51(mel_c, raw["log_rms"], raw["harm"], raw["zcr"])
        T = feats.shape[0]
        if T < 4:
            return None

        parsed_segs: list[tuple[int, int, int]] = []
        locus_samples: list[tuple[int, int, np.ndarray]] = []
        prev_pi = None
        for s_s, e_s, sym in segs:
            pi = p2i.get(sym)
            if pi is None:
                continue
            f0 = max(0, int(round(s_s * 100.0)))
            f1 = min(T, int(round(e_s * 100.0)))
            if f1 <= f0:
                continue
            parsed_segs.append((f0, f1, pi))
            if prev_pi is not None and 2 <= f0 <= T - 2:
                c_prev = phone_class_id(vocab[prev_pi])
                c_cur = phone_class_id(sym)
                locus_samples.append((c_prev, c_cur, locus[f0].astype(np.float32)))
            prev_pi = pi

        if not parsed_segs:
            return None

        est_snr = float(ns["est_snr_db"])
        w_arr = None if est_snr >= 24.0 else ns["feat_weights"].astype(np.float32)

        noisy_view = None
        if make_noisy:
            w_mix = mix_snr(x16, fast_synth_noise(len(x16), noise_kind, 7000 + idx), noise_snr)
            raw_n = extract_raw_frames(w_mix)
            ns_n = analyze_noise_and_speech(
                raw_n["mel"], raw_n["mel_comb"], raw_n["log_rms"], raw_n["harm"],
                raw_n["zcr"], raw_n["flux"], raw_n["burst"], enabled=True,
            )
            if ns_n["has_speech"] and raw_n["mel"].shape[0] >= 4:
                mel_cn, _ = estimate_and_apply_vessel_inv(
                    ns_n["mel_clean"], raw_n["log_rms"], raw_n["harm"], canon_mu, canon_std,
                    speech_mask=ns_n["speech_mask"], enabled=True,
                )
                F_n = assemble_features(
                    mel_cn, raw_n["log_rms"], raw_n["harm"], raw_n["zcr"], raw_n["flux"], raw_n["burst"],
                    speech_mask=ns_n["speech_mask"],
                )
                Tn = F_n.shape[0]
                segs_n = [(f0, min(f1, Tn), pi) for f0, f1, pi in parsed_segs if f0 < Tn and min(f1, Tn) > f0]
                if segs_n:
                    noisy_view = (
                        F_n.astype(np.float32),
                        ns_n["feat_weights"].astype(np.float32),
                        segs_n,
                        0.32 * weight,
                    )

        return {
            "wav_path": wav_path,
            "feats": feats.astype(np.float32),
            "weights": w_arr,
            "segs": parsed_segs,
            "weight": float(weight),
            "locus_samples": locus_samples,
            "noisy_view": noisy_view,
        }
    except Exception:
        return None


def _fit_shared_prec_k3_scaled(
    X: np.ndarray,
    global_var: np.ndarray,
    *,
    single_mode: bool = False,
    shrink: float = 0.20,
    rank: int = RANK,
    max_em_samples: int = 30000,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, float]:
    n_orig, D = X.shape
    if n_orig > max_em_samples:
        step = max(1, n_orig // max_em_samples)
        X = X[::step][:max_em_samples].astype(np.float64, copy=False)
    else:
        X = X.astype(np.float64, copy=False)
    n = X.shape[0]

    mu_all = X.mean(axis=0)
    means = np.repeat(mu_all[None, :], K_SUB, axis=0)
    mix_nll = np.full(K_SUB, math.log(float(K_SUB)), dtype=np.float64)

    if not single_mode and n >= 24:
        xc0 = X - mu_all
        inv_s = 1.0 / np.sqrt(global_var)
        xw0 = xc0 * inv_s
        cov0 = (xw0.T @ xw0) / float(n)
        _, vecs = np.linalg.eigh(cov0)
        v1 = vecs[:, -1]
        if v1[int(np.argmax(np.abs(v1)))] < 0.0:
            v1 = -v1
        proj = xw0 @ v1
        q1, q2 = np.percentile(proj, [33.3, 66.7])
        assign = np.where(proj <= q1, 0, np.where(proj <= q2, 1, 2))
        cent = np.empty((K_SUB, D), dtype=np.float64)
        for k in range(K_SUB):
            mk = assign == k
            cent[k] = X[mk].mean(axis=0) if np.any(mk) else mu_all

        inv_v = 1.0 / global_var
        x2_v = np.sum(X * X * inv_v, axis=1, keepdims=True)
        for _ in range(8):
            c_v = cent * inv_v[None, :]
            c2_v = np.sum(cent * c_v, axis=1)[None, :]
            d2 = x2_v - 2.0 * (X @ c_v.T) + c2_v
            assign = np.argmin(d2, axis=1)
            for k in range(K_SUB):
                mk = assign == k
                if int(np.sum(mk)) >= 4:
                    cent[k] = X[mk].mean(axis=0)
                else:
                    cent[k] = mu_all

        for k in range(K_SUB):
            mk = assign == k
            nk = int(np.sum(mk))
            if nk >= 6:
                means[k] = (nk * X[mk].mean(axis=0) + 5.0 * mu_all) / float(nk + 5.0)
            else:
                means[k] = mu_all
            mix_nll[k] = -math.log((nk + 2.0) / float(n + 2.0 * K_SUB))
        res = X - means[assign]
    else:
        res = X - mu_all

    var_emp = np.mean(res * res, axis=0)
    alpha = max(shrink, 25.0 / (n + 25.0))
    var_reg = (1.0 - alpha) * var_emp + alpha * global_var
    var_reg = np.maximum(0.28 * global_var, var_reg)
    var_reg = np.maximum(0.05, var_reg)

    diag_prec = 1.0 / var_reg
    log_det = float(np.sum(np.log(var_reg)))

    U = np.zeros((rank, D), dtype=np.float64)
    if n >= 24 and rank > 0:
        inv_std = np.sqrt(diag_prec)
        xw = res * inv_std
        corr_shrink = max(shrink, 40.0 / (n + 40.0))
        C = (1.0 - corr_shrink) * ((xw.T @ xw) / float(n)) + corr_shrink * np.eye(D)
        eigvals, eigvecs = np.linalg.eigh(C)
        eigvals = np.maximum(0.20, eigvals)
        k_out = 0
        ld_corr = 0.0
        for idx in range(D):
            if k_out >= rank:
                break
            lam = float(eigvals[idx])
            if lam < 0.88:
                boost = min(2.6, math.sqrt((1.0 / lam) - 1.0))
                U[k_out] = boost * eigvecs[:, idx] * inv_std
                ld_corr += math.log(lam)
                k_out += 1
        log_det += ld_corr

    return means, mix_nll, diag_prec, U, log_det


# Fork-shared Pass-3 globals (zero-copy CoW on Linux)
_G_VIEWS: list[tuple] = []
_G_SCORER: dict | None = None
_G_MEAN: np.ndarray | None = None
_G_BMMI_MARGIN: float = 12.0


def _worker_bmmi_chunk(chunk_range: tuple[int, int]) -> tuple[np.ndarray, np.ndarray, int]:
    lo, hi = chunk_range
    sc = _G_SCORER
    mean_arr = _G_MEAN
    assert sc is not None and mean_arr is not None
    P = sc["P"]
    num_mu = np.zeros_like(mean_arr)
    den_mu = np.zeros((P, 3, K_SUB), dtype=np.float64)
    n_active = 0
    margin = _G_BMMI_MARGIN

    for idx in range(lo, hi):
        F32, W32, segs, view_w = _G_VIEWS[idx]
        T = F32.shape[0]
        if T == 0:
            continue
        nll, best_k = _score_frames_fast_f32(sc, F32, W32)
        for f0, f1, pi in segs:
            L = f1 - f0
            if pi == 0:
                seg_sc = nll[f0:f1, :, 1].sum(axis=0)
                slices = ((f0, f1, 1),)
            elif L >= 3:
                c1 = f0 + L // 3
                c2 = f0 + (2 * L) // 3
                seg_sc = (
                    nll[f0:c1, :, 0].sum(axis=0)
                    + nll[c1:c2, :, 1].sum(axis=0)
                    + nll[c2:f1, :, 2].sum(axis=0)
                )
                slices = ((f0, c1, 0), (c1, c2, 1), (c2, f1, 2))
            elif L == 2:
                seg_sc = nll[f0 : f0 + 1, :, 0].sum(axis=0) + nll[f0 + 1 : f1, :, 2].sum(axis=0)
                slices = ((f0, f0 + 1, 0), (f0 + 1, f1, 2))
            else:
                seg_sc = nll[f0:f1, :, 1].sum(axis=0)
                slices = ((f0, f1, 1),)

            sc_true = float(seg_sc[pi])
            seg_comp = seg_sc.copy()
            seg_comp[pi] = 1e18
            p_riv = int(np.argmin(seg_comp))
            sc_riv = float(seg_comp[p_riv])
            gap = margin - (sc_riv - sc_true)
            gamma = view_w / (1.0 + math.exp(-max(-20.0, min(20.0, gap / 8.0))))
            if gamma < 0.015:
                continue
            n_active += 1

            for a, b, st in slices:
                if b <= a:
                    continue
                rst = 1 if p_riv == 0 else st
                Xm = F32[a:b]
                kt_arr = best_k[a:b, pi, st]
                kr_arr = best_k[a:b, p_riv, rst]
                if W32 is None:
                    for k in range(K_SUB):
                        mt = kt_arr == k
                        nt = int(np.sum(mt))
                        if nt > 0:
                            num_mu[pi, st, k] += gamma * (np.sum(Xm[mt], axis=0, dtype=np.float64) - nt * mean_arr[pi, st, k])
                            den_mu[pi, st, k] += gamma * nt
                        mr = kr_arr == k
                        nr = int(np.sum(mr))
                        if nr > 0:
                            num_mu[p_riv, rst, k] -= gamma * (np.sum(Xm[mr], axis=0, dtype=np.float64) - nr * mean_arr[p_riv, rst, k])
                            den_mu[p_riv, rst, k] += gamma * nr
                else:
                    Wm = W32[a:b]
                    for k in range(K_SUB):
                        mt = kt_arr == k
                        if np.any(mt):
                            g_w = gamma * Wm[mt].astype(np.float64)
                            num_mu[pi, st, k] += np.sum(g_w * (Xm[mt] - mean_arr[pi, st, k]), axis=0)
                            den_mu[pi, st, k] += float(np.sum(g_w)) / float(FEAT_DIM)
                        mr = kr_arr == k
                        if np.any(mr):
                            g_w = gamma * Wm[mr].astype(np.float64)
                            num_mu[p_riv, rst, k] -= np.sum(g_w * (Xm[mr] - mean_arr[p_riv, rst, k]), axis=0)
                            den_mu[p_riv, rst, k] += float(np.sum(g_w)) / float(FEAT_DIM)

    return num_mu, den_mu, n_active


def _run_rust_segments_parallel(
    rust_bin: Path,
    model_path: Path,
    wav_paths: list[str],
    workers: int,
) -> list[dict]:
    n = len(wav_paths)
    if n == 0:
        return []
    k = max(1, min(workers, n))
    chunk = (n + k - 1) // k
    with tempfile.TemporaryDirectory() as td:
        td_p = Path(td)
        procs = []
        out_files = []
        for ci, i in enumerate(range(0, n, chunk)):
            sub = wav_paths[i : i + chunk]
            of = td_p / f"seg_{ci}.jsonl"
            out_files.append(of)
            fp = of.open("w", encoding="utf-8")
            cmd = [str(rust_bin), str(model_path), "--segments"] + sub
            procs.append((subprocess.Popen(cmd, stdout=fp, stderr=subprocess.PIPE, text=True), fp))
        for p, fp in procs:
            _, stderr = p.communicate()
            fp.close()
            if p.returncode != 0:
                raise RuntimeError(f"mimi21_rust failed ({p.returncode}): {stderr[:300]}")
        out: list[dict] = []
        for of in out_files:
            for line in of.read_text(encoding="utf-8").splitlines():
                if line.strip():
                    out.append(json.loads(line))
    assert len(out) == n, f"rust output count mismatch: {len(out)} != {n}"
    return out


# ---------------------------------------------------------------------------
# Subcommands
# ---------------------------------------------------------------------------

def cmd_align(args: argparse.Namespace) -> None:
    t0 = time.perf_counter()
    records = [json.loads(l) for l in args.in_jsonl.read_text(encoding="utf-8").splitlines() if l.strip()]
    n = len(records)
    k = max(1, min(args.workers, n))
    chunk = (n + k - 1) // k

    with tempfile.TemporaryDirectory() as td:
        td_p = Path(td)
        procs = []
        out_files = []
        for ci, i in enumerate(range(0, n, chunk)):
            sub = records[i : i + chunk]
            tsv = td_p / f"align_{ci}.tsv"
            lines = [f"{r['wav_path']}\t{' '.join(r['ref'])}" for r in sub]
            tsv.write_text("\n".join(lines) + "\n", encoding="utf-8")
            of = td_p / f"align_out_{ci}.jsonl"
            out_files.append(of)
            fp = of.open("w", encoding="utf-8")
            cmd = [str(args.rust_bin), str(args.model), f"--align-file={tsv}"]
            procs.append((subprocess.Popen(cmd, stdout=fp, stderr=subprocess.PIPE, text=True), fp))

        for p, fp in procs:
            _, stderr = p.communicate()
            fp.close()
            if p.returncode != 0:
                raise RuntimeError(f"mimi21_rust --align-file failed ({p.returncode}): {stderr[:300]}")

        results: list[dict] = []
        for of in out_files:
            for line in of.read_text(encoding="utf-8").splitlines():
                if line.strip():
                    results.append(json.loads(line))

    assert len(results) == n
    aligned_rows: list[dict] = []
    n_fail = 0
    genders: dict[str, int] = {}
    lams_m, lams_f = [], []
    for rec, res in zip(records, results):
        if res.get("guard") != "ok" or not res.get("segments"):
            n_fail += 1
            continue
        segs = res["segments"]
        non_sil = [s[0] for s in segs if s[0] != "sil"]
        if non_sil != rec["ref"]:
            n_fail += 1
            continue
        phones_rec = [
            {"symbol": str(sym), "start_sample": int(a) * 160, "end_sample": int(b) * 160}
            for sym, a, b in segs
            if int(b) > int(a)
        ]
        g = rec.get("gender", "UNKNOWN")
        lam = float(res.get("lambda", 1.0))
        if g == "MALE":
            lams_m.append(lam)
        elif g == "FEMALE":
            lams_f.append(lam)
        aligned_rows.append({
            "id": rec["id"],
            "wav_path": rec["wav_path"],
            "sample_rate": 16000,
            "gender": g,
            "lambda": lam,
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
        f"[pure-DSP align] input={n}, aligned={len(aligned_rows)}, failed={n_fail}, "
        f"genders={genders}, lam_M_med={np.median(lams_m) if lams_m else 0:.3f}, "
        f"lam_F_med={np.median(lams_f) if lams_f else 0:.3f}, elapsed={time.perf_counter()-t0:.1f}s",
        flush=True,
    )


def cmd_fit_canon(args: argparse.Namespace) -> None:
    t0 = time.perf_counter()
    rows = load_training_manifests(args.train_jsonl)
    fleurs_items = [(r["wav_path"], r["segs"]) for r in rows if r["source"] == "fleurs"]
    jsut_items = [(r["wav_path"], r["segs"]) for r in rows if r["source"] != "fleurs"]
    if len(jsut_items) > args.max_jsut:
        stride = max(1, len(jsut_items) // args.max_jsut)
        jsut_items = jsut_items[::stride][: args.max_jsut]
    items = jsut_items + fleurs_items
    print(f"[Pass 1] Fitting VesselOp iter2 on {len(items)} utts ({len(jsut_items)} jsut + {len(fleurs_items)} fleurs)...", flush=True)
    with ProcessPoolExecutor(max_workers=args.workers) as ex:
        utt_voiced = [res for res in ex.map(_worker_vowel_frames, items, chunksize=32) if res is not None]
    tmpl = fit_canonical_vowel_template_iter2(utt_voiced)
    args.out_canon.parent.mkdir(parents=True, exist_ok=True)
    np.savez(args.out_canon, canon_mu=tmpl["canon_mu"], canon_std=tmpl["canon_std"])
    print(
        f"[Pass 1] Saved {args.out_canon} (utts={len(utt_voiced)}, "
        f"canon_std_mean={tmpl['canon_std'].mean():.3f}) in {time.perf_counter()-t0:.1f}s",
        flush=True,
    )


def cmd_extract_cache(args: argparse.Namespace) -> None:
    t0 = time.perf_counter()
    c_npz = np.load(args.canon)
    canon_mu = c_npz["canon_mu"].astype(np.float64)
    canon_std = c_npz["canon_std"].astype(np.float64)
    rows = load_training_manifests(
        [args.train_jsonl],
        fleurs_male_weight=args.fleurs_male_weight,
        fleurs_female_weight=args.fleurs_female_weight,
    )
    vocab = SPEECH_35_VOCAB
    p2i = {p: i for i, p in enumerate(vocab)}
    n_tot = len(rows)

    kinds = ("gust_motor", "modulated_r17", "white")
    snrs = (2.0, 6.0, 10.0, 14.0)
    noisy_indices: set[int] = set()
    if args.noisy_cap > 0:
        scored = sorted(range(n_tot), key=lambda i: hashlib.sha256(f"mc21|{rows[i]['id']}".encode()).hexdigest())
        noisy_indices = set(scored[: min(args.noisy_cap, n_tot)])

    tasks = [
        (
            i, r["wav_path"], r["segs"], r["weight"], p2i, vocab,
            canon_mu, canon_std,
            i in noisy_indices,
            kinds[i % len(kinds)],
            snrs[(i // len(kinds)) % len(snrs)],
        )
        for i, r in enumerate(rows)
    ]
    print(f"[Pass 2a] Extracting {n_tot} clean + {len(noisy_indices)} noisy views from {args.train_jsonl.name}...", flush=True)
    cached: list[dict] = []
    noisy_views: list[tuple] = []
    with ProcessPoolExecutor(max_workers=args.workers) as ex:
        for res in ex.map(_worker_canonicalize, tasks, chunksize=24):
            if res is None:
                continue
            nv = res.pop("noisy_view")
            if nv is not None:
                noisy_views.append(nv)
            cached.append(res)

    args.out_cache.parent.mkdir(parents=True, exist_ok=True)
    with args.out_cache.open("wb") as fp:
        pickle.dump({"vocab": vocab, "cached": cached, "noisy_views": noisy_views}, fp, protocol=pickle.HIGHEST_PROTOCOL)
    sz_mb = args.out_cache.stat().st_size / (1024.0 * 1024.0)
    print(
        f"[Pass 2a] Saved {args.out_cache} ({len(cached)} clean + {len(noisy_views)} noisy, "
        f"{sz_mb:.1f} MB) in {time.perf_counter()-t0:.1f}s",
        flush=True,
    )


def cmd_train_cached(args: argparse.Namespace) -> None:
    t_all = time.perf_counter()
    c_npz = np.load(args.canon)
    canon_mu = c_npz["canon_mu"].astype(np.float64)
    canon_std = c_npz["canon_std"].astype(np.float64)

    vocab = SPEECH_35_VOCAB
    p2i = {p: i for i, p in enumerate(vocab)}
    P = len(vocab)

    cached: list[dict] = []
    noisy_views: list[tuple] = []
    for cp in args.caches:
        with cp.open("rb") as fp:
            blob = pickle.load(fp)
        cached.extend(blob["cached"])
        noisy_views.extend(blob["noisy_views"])
    print(f"[Load] Loaded {len(cached)} clean + {len(noisy_views)} noisy views in {time.perf_counter()-t_all:.1f}s", flush=True)

    if args.init_model is not None:
        model = Mimi21Model.load_mimi21(args.init_model)
        anchor = Mimi21Model.load_mimi21(args.anchor_mle_model) if args.anchor_mle_model is not None else model
        mu_mle = anchor.mean.copy()
        bg_mle = anchor.bigram_nll.copy()
        print(f"[Resume] Loaded init model {args.init_model} (anchor={args.anchor_mle_model or args.init_model})", flush=True)
    else:
        # Pass 2b: MLE Shared-Precision K=3 + 51D Locus
        t_fit = time.perf_counter()
        state_frames: list[list[list[np.ndarray]]] = [[[] for _ in range(3)] for _ in range(P)]
        dur_lists: list[list[int]] = [[] for _ in range(P)]
        locus_lists: list[list[list[np.ndarray]]] = [[[] for _ in range(N_CLASSES)] for _ in range(N_CLASSES)]
        all_locus: list[np.ndarray] = []
        bigram_counts = np.full((P, P), 0.25, dtype=np.float64)
        unigram_counts = np.full(P, 0.5, dtype=np.float64)

        for res in cached:
            F = res["feats"]
            wt = float(res["weight"])
            reps = max(1, int(round(wt)))
            for ca, cb, lv in res.pop("locus_samples", []):
                locus_lists[ca][cb].append(lv)
                all_locus.append(lv)
            prev_pi = None
            for f0, f1, pi in res["segs"]:
                L = f1 - f0
                dur_lists[pi].append(L)
                unigram_counts[pi] += wt
                if prev_pi is not None:
                    bigram_counts[prev_pi, pi] += wt
                prev_pi = pi
                if pi == 0:
                    for st in range(3):
                        state_frames[0][st].append(F[f0:f1])
                elif L >= 3:
                    c1 = f0 + max(1, L // 3)
                    c2 = f0 + max(c1 - f0 + 1, (2 * L) // 3)
                    c2 = min(c2, f1 - 1)
                    for _ in range(reps):
                        state_frames[pi][0].append(F[f0:c1])
                        state_frames[pi][1].append(F[c1:c2])
                        state_frames[pi][2].append(F[c2:f1])
                elif L == 2:
                    for _ in range(reps):
                        state_frames[pi][0].append(F[f0 : f0 + 1])
                        state_frames[pi][1].append(F[f0:f1])
                        state_frames[pi][2].append(F[f1 - 1 : f1])
                else:
                    for _ in range(reps):
                        for st in range(3):
                            state_frames[pi][st].append(F[f0:f1])

        ss_within = np.zeros(FEAT_DIM, dtype=np.float64)
        n_within = 0
        for pi in range(1, P):
            parts = [np.vstack(state_frames[pi][st]) for st in range(3) if state_frames[pi][st]]
            if not parts:
                continue
            Xp = np.vstack(parts)
            if Xp.shape[0] > 40000:
                Xp = Xp[:: max(1, Xp.shape[0] // 40000)]
            Xp64 = Xp.astype(np.float64, copy=False)
            xc = Xp64 - Xp64.mean(axis=0, keepdims=True)
            ss_within += np.sum(xc * xc, axis=0)
            n_within += Xp64.shape[0]
        global_var = np.maximum(0.08, ss_within / max(1, n_within))

        mean = np.zeros((P, 3, K_SUB, FEAT_DIM), dtype=np.float64)
        mix_nll = np.full((P, 3, K_SUB), math.log(float(K_SUB)), dtype=np.float64)
        diag_prec = np.ones((P, 3, FEAT_DIM), dtype=np.float64)
        U = np.zeros((P, 3, RANK, FEAT_DIM), dtype=np.float64)
        log_det = np.zeros((P, 3), dtype=np.float64)
        for pi in range(P):
            pooled_p = np.vstack([np.vstack(state_frames[pi][st]) for st in range(3) if state_frames[pi][st]])
            for st in range(3):
                Xs = np.vstack(state_frames[pi][st]) if state_frames[pi][st] else pooled_p
                if Xs.shape[0] < 8:
                    Xs = np.vstack([Xs, pooled_p])
                mk, mnk, dp, u_mat, ld = _fit_shared_prec_k3_scaled(
                    Xs, global_var, single_mode=(pi == 0), shrink=args.shrink
                )
                mean[pi, st] = mk
                mix_nll[pi, st] = mnk
                diag_prec[pi, st] = dp
                U[pi, st] = u_mat
                log_det[pi, st] = ld
        del state_frames

        dur_mu = np.zeros(P, dtype=np.float64)
        dur_sd = np.full(P, 0.55, dtype=np.float64)
        dur_min = np.full(P, 3, dtype=np.int32)
        dur_max = np.full(P, 28, dtype=np.int32)
        for pi, p in enumerate(vocab):
            if pi == 0:
                dur_mu[0] = math.log(12.0)
                dur_sd[0] = 1.2
                dur_min[0] = 2
                dur_max[0] = 60
            else:
                d = np.array(dur_lists[pi], dtype=np.float64) if dur_lists[pi] else np.array([7.0])
                ld_v = np.log(np.maximum(1.0, d))
                dur_mu[pi] = float(ld_v.mean())
                dur_sd[pi] = float(max(0.30, min(0.85, ld_v.std() + 0.12)))
                dur_min[pi] = 2 if p in SHORT_PHONES else 3
                dur_max[pi] = int(max(18, min(32, int(np.percentile(d, 98)) + 4)))

        all_L = np.vstack(all_locus).astype(np.float64, copy=False)
        all_L_sub = all_L[:: max(1, all_L.shape[0] // 120000)] if all_L.shape[0] > 120000 else all_L
        g_l_mu = all_L_sub.mean(axis=0)
        g_l_var = np.maximum(0.15, np.var(all_L_sub, axis=0))
        locus_mean = np.zeros((N_CLASSES, N_CLASSES, LOCUS_DIM), dtype=np.float64)
        locus_prec = np.ones((N_CLASSES, N_CLASSES, LOCUS_DIM), dtype=np.float64)
        locus_logdet = np.zeros((N_CLASSES, N_CLASSES), dtype=np.float64)
        for ca in range(N_CLASSES):
            for cb in range(N_CLASSES):
                lst = locus_lists[ca][cb]
                if len(lst) >= 4:
                    arr = np.vstack(lst).astype(np.float64, copy=False)
                    n_l = arr.shape[0]
                    sh = max(0.12, 12.0 / (n_l + 12.0))
                    mu_l = (1.0 - sh) * arr.mean(axis=0) + sh * g_l_mu
                    var_l = np.maximum(0.12, (1.0 - sh) * np.var(arr, axis=0) + sh * g_l_var)
                else:
                    mu_l = g_l_mu
                    var_l = g_l_var
                locus_mean[ca, cb] = mu_l
                locus_prec[ca, cb] = 1.0 / var_l
                locus_logdet[ca, cb] = float(np.sum(np.log(var_l)))
        del locus_lists, all_locus, all_L

        row_sums = bigram_counts.sum(axis=1, keepdims=True)
        bigram_nll = -np.log(bigram_counts / row_sums)
        unigram_nll = -np.log(unigram_counts / unigram_counts.sum())

        model = Mimi21Model(
            vocab=vocab, canon_mu=canon_mu, canon_std=canon_std,
            mean=mean, mix_nll=mix_nll, diag_prec=diag_prec, U=U, log_det=log_det,
            dur_mu=dur_mu, dur_sd=dur_sd, dur_min=dur_min, dur_max=dur_max,
            locus_mean=locus_mean, locus_prec=locus_prec, locus_logdet=locus_logdet,
            bigram_nll=bigram_nll, unigram_nll=unigram_nll,
        )
        print(f"[Pass 2b] MLE K=3 + 51D Locus fitted in {time.perf_counter()-t_fit:.1f}s", flush=True)
        if args.out_mle_model:
            sz_m = model.save_mimi21(args.out_mle_model)
            print(f"  [Saved MLE] {args.out_mle_model} ({sz_m:,} B)", flush=True)

        mu_mle = model.mean.copy()
        bg_mle = model.bigram_nll.copy()

    # Pass 3: Ultra-fast float32 4-core Multi-Condition Seg-bMMI
    if args.bmmi_epochs > 0:
        global _G_VIEWS, _G_SCORER, _G_MEAN, _G_BMMI_MARGIN
        _G_VIEWS = [
            (c["feats"], c["weights"], c["segs"], c["weight"]) for c in cached
        ] + noisy_views
        _G_BMMI_MARGIN = args.bmmi_margin
        nv_tot = len(_G_VIEWS)
        chunk = (nv_tot + args.workers - 1) // args.workers
        ranges = [(i, min(nv_tot, i + chunk)) for i in range(0, nv_tot, chunk)]
        print(f"[Pass 3] Running {args.bmmi_epochs} epochs of fast-f32 Seg-bMMI on {nv_tot} views ({args.workers} cores)...", flush=True)
        fork_ctx = multiprocessing.get_context("fork")
        for ep in range(args.bmmi_epochs):
            te = time.perf_counter()
            _G_SCORER = _precompute_scorer_f32(model)
            _G_MEAN = model.mean
            with ProcessPoolExecutor(max_workers=args.workers, mp_context=fork_ctx) as ex:
                parts = list(ex.map(_worker_bmmi_chunk, ranges))
            num_mu = sum(p[0] for p in parts)
            den_mu = sum(p[1] for p in parts)
            n_act = sum(p[2] for p in parts)
            step_mu = num_mu / (den_mu[:, :, :, None] + 40.0)
            model.mean = model.mean + args.bmmi_lr * step_mu + args.bmmi_l2 * (mu_mle - model.mean)
            model.mean[0, 0] = model.mean[0, 1]
            model.mean[0, 2] = model.mean[0, 1]
            if args.out_bmmi_model:
                model.save_mimi21(args.out_bmmi_model)
            print(f"  [Pass 3] epoch {ep+1}/{args.bmmi_epochs} active_segs={n_act} ({time.perf_counter()-te:.1f}s)", flush=True)
        _G_VIEWS = []
        _G_SCORER = None
        _G_MEAN = None
        if args.out_bmmi_model:
            sz_b = Path(args.out_bmmi_model).stat().st_size
            print(f"  [Saved Seg-bMMI] {args.out_bmmi_model} ({sz_b:,} B)", flush=True)

    # Pass 4: Rust-Accelerated Sequence-Level Viterbi-bMMI
    if args.seq_epochs > 0:
        print(f"[Pass 4] Running {args.seq_epochs} epochs of Rust-accelerated Seq-Viterbi-bMMI...", flush=True)
        n_c = len(cached)
        with tempfile.TemporaryDirectory() as td:
            tmp_model = Path(td) / "pass4_iter.mimi21"
            for ep in range(args.seq_epochs):
                te = time.perf_counter()
                model.save_mimi21(tmp_model)
                if args.seq_utts_per_epoch >= n_c:
                    sub_idx = list(range(n_c))
                else:
                    stride = n_c / float(args.seq_utts_per_epoch)
                    offset = (ep * (n_c // max(1, args.seq_epochs))) % n_c
                    sub_idx = [int((offset + j * stride) % n_c) for j in range(args.seq_utts_per_epoch)]

                t_ru = time.perf_counter()
                wavs = [cached[i]["wav_path"] for i in sub_idx]
                rust_out = _run_rust_segments_parallel(args.rust_bin, tmp_model, wavs, args.workers)
                rust_s = time.perf_counter() - t_ru
                sc_f32 = _precompute_scorer_f32(model)

                num_mu = np.zeros_like(model.mean)
                den_mu = np.zeros((P, 3, K_SUB), dtype=np.float64)
                d_bg = np.zeros_like(model.bigram_nll)
                n_diff_frames = 0
                n_tot_frames = 0

                for i_c, r_out in zip(sub_idx, rust_out):
                    if r_out.get("guard") != "ok":
                        continue
                    item = cached[i_c]
                    F32 = item["feats"]
                    T = F32.shape[0]
                    if T < 4:
                        continue
                    wt = item["weight"]

                    op = np.zeros(T, dtype=np.int32)
                    ost = np.ones(T, dtype=np.int32)
                    ref_seq = []
                    for f0, f1, pi in item["segs"]:
                        ref_seq.append(pi)
                        op[f0:f1] = pi
                        L = f1 - f0
                        if pi == 0 or L == 1:
                            ost[f0:f1] = 1
                        elif L == 2:
                            ost[f0] = 0
                            ost[f0 + 1] = 2
                        else:
                            c1 = f0 + L // 3
                            c2 = f0 + (2 * L) // 3
                            ost[f0:c1] = 0
                            ost[c1:c2] = 1
                            ost[c2:f1] = 2

                    hp = np.zeros(T, dtype=np.int32)
                    hst = np.ones(T, dtype=np.int32)
                    hyp_seq = []
                    for sym, a, b in r_out.get("segments", []):
                        pi = p2i.get(sym, 0)
                        hyp_seq.append(pi)
                        a = max(0, int(a))
                        b = min(T, int(b))
                        if b <= a:
                            continue
                        hp[a:b] = pi
                        L = b - a
                        if pi == 0 or L == 1:
                            hst[a:b] = 1
                        elif L == 2:
                            hst[a] = 0
                            hst[a + 1] = 2
                        else:
                            c1 = a + L // 3
                            c2 = a + (2 * L) // 3
                            hst[a:c1] = 0
                            hst[c1:c2] = 1
                            hst[c2:b] = 2

                    diff_t = np.nonzero(hp != op)[0]
                    n_tot_frames += T
                    if len(diff_t) == 0:
                        continue
                    n_diff_frames += len(diff_t)

                    _, best_k = _score_frames_fast_f32(sc_f32, F32, item["weights"])
                    pt_a = op[diff_t]
                    stt_a = np.where(pt_a == 0, 1, ost[diff_t])
                    ph_a = hp[diff_t]
                    sth_a = np.where(ph_a == 0, 1, hst[diff_t])
                    kt_a = best_k[diff_t, pt_a, stt_a]
                    kh_a = best_k[diff_t, ph_a, sth_a]
                    Xd = F32[diff_t].astype(np.float64)
                    np.add.at(num_mu, (pt_a, stt_a, kt_a), wt * (Xd - model.mean[pt_a, stt_a, kt_a]))
                    np.add.at(den_mu, (pt_a, stt_a, kt_a), wt)
                    np.add.at(num_mu, (ph_a, sth_a, kh_a), -wt * (Xd - model.mean[ph_a, sth_a, kh_a]))
                    np.add.at(den_mu, (ph_a, sth_a, kh_a), wt)

                    if args.seq_lr_bg > 0.0:
                        for a, b in zip(ref_seq[:-1], ref_seq[1:]):
                            d_bg[a, b] -= wt
                        for a, b in zip(hyp_seq[:-1], hyp_seq[1:]):
                            d_bg[a, b] += wt

                step_mu = num_mu / (den_mu[:, :, :, None] + 60.0)
                model.mean = model.mean + args.seq_lr_mu * step_mu + args.bmmi_l2 * (mu_mle - model.mean)
                model.mean[0, 0] = model.mean[0, 1]
                model.mean[0, 2] = model.mean[0, 1]
                if args.seq_lr_bg > 0.0:
                    model.bigram_nll = np.clip(
                        model.bigram_nll + args.seq_lr_bg * np.tanh(d_bg / 40.0) + 0.12 * (bg_mle - model.bigram_nll),
                        0.1,
                        9.0,
                    )
                model.save_mimi21(args.out_model)
                err_pct = 100.0 * n_diff_frames / max(1, n_tot_frames)
                print(
                    f"  [Pass 4] epoch {ep+1}/{args.seq_epochs} utts={len(sub_idx)} "
                    f"frame_mismatch={err_pct:.2f}% (rust={rust_s:.1f}s, total={time.perf_counter()-te:.1f}s)",
                    flush=True,
                )

    sz = model.save_mimi21(args.out_model)
    print(f"[SAVED FINAL] {args.out_model} ({sz:,} B = {sz/1024.0:.2f} KB) total={time.perf_counter()-t_all:.1f}s", flush=True)


def main() -> None:
    os.umask(0o077)
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_al = sub.add_parser("align")
    p_al.add_argument("--rust-bin", type=Path, required=True)
    p_al.add_argument("--model", type=Path, required=True)
    p_al.add_argument("--in-jsonl", type=Path, required=True)
    p_al.add_argument("--out-jsonl", type=Path, required=True)
    p_al.add_argument("--workers", type=int, default=4)

    p_fc = sub.add_parser("fit-canon")
    p_fc.add_argument("--train-jsonl", type=Path, nargs="+", required=True)
    p_fc.add_argument("--out-canon", type=Path, required=True)
    p_fc.add_argument("--max-jsut", type=int, default=1000)
    p_fc.add_argument("--workers", type=int, default=4)

    p_ec = sub.add_parser("extract-cache")
    p_ec.add_argument("--canon", type=Path, required=True)
    p_ec.add_argument("--train-jsonl", type=Path, required=True)
    p_ec.add_argument("--out-cache", type=Path, required=True)
    p_ec.add_argument("--noisy-cap", type=int, default=1500)
    p_ec.add_argument("--fleurs-male-weight", type=float, default=2.5)
    p_ec.add_argument("--fleurs-female-weight", type=float, default=1.5)
    p_ec.add_argument("--workers", type=int, default=4)

    p_tc = sub.add_parser("train-cached")
    p_tc.add_argument("--canon", type=Path, required=True)
    p_tc.add_argument("--caches", type=Path, nargs="+", required=True)
    p_tc.add_argument("--init-model", type=Path, default=None)
    p_tc.add_argument("--anchor-mle-model", type=Path, default=None)
    p_tc.add_argument("--out-model", type=Path, required=True)
    p_tc.add_argument("--out-mle-model", type=Path, default=None)
    p_tc.add_argument("--out-bmmi-model", type=Path, default=None)
    p_tc.add_argument("--rust-bin", type=Path, required=True)
    p_tc.add_argument("--workers", type=int, default=4)
    p_tc.add_argument("--bmmi-epochs", type=int, default=6)
    p_tc.add_argument("--seq-epochs", type=int, default=3)
    p_tc.add_argument("--seq-utts-per-epoch", type=int, default=2500)
    p_tc.add_argument("--shrink", type=float, default=0.20)
    p_tc.add_argument("--bmmi-lr", type=float, default=0.25)
    p_tc.add_argument("--bmmi-margin", type=float, default=12.0)
    p_tc.add_argument("--bmmi-l2", type=float, default=0.04)
    p_tc.add_argument("--seq-lr-mu", type=float, default=0.14)
    p_tc.add_argument("--seq-lr-bg", type=float, default=0.05)

    args = ap.parse_args()
    if args.cmd == "align":
        cmd_align(args)
    elif args.cmd == "fit-canon":
        cmd_fit_canon(args)
    elif args.cmd == "extract-cache":
        cmd_extract_cache(args)
    elif args.cmd == "train-cached":
        cmd_train_cached(args)


if __name__ == "__main__":
    main()
