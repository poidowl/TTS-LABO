"""Comprehensive full-corpus benchmark suite for MIMI R21/R22 + paired HuBERT ONNX.

Evaluates a `.mimi21` model via the zero-dependency Rust engine (`mimi21_rust`) on:
  1. JSUT held-out (15 utts, 1,075 phones) + clean Python/Rust bit-exact parity
  2. Amitaro 0-shot (15 utts, 764 phones, unseen high-pitched voice)
  3. +10 dB gust_motor, +10 dB modulated_r17, 0 dB modulated_r17 (with noisy parity!)
  4. Non-speech 30 x 5s stress test (white, pure_tone, clicks, gust_motor, mod_r17)
  5. Sparse 6 phones embedded in 5s silence (15 utts)
  6. Google FLEURS ja_jp locked test (unseen multi-speaker, ~317 clips, ~36k phones,
     broken down by all / simple / other / MALE / FEMALE + single-core xRT!)

Also supports `--hubert-fleurs` (invoked with the ONNX venv) to run live 122 MB
HuBERT Phoneme CTC (1 CPU core) on the EXACT same FLEURS locked test split for
an apples-to-apples paired duel!

All outputs contain ONLY anonymous aggregate counts and timings (never audio,
transcripts, or individual phone sequences).
"""

from __future__ import annotations

import argparse
import gzip
import json
import subprocess
import tempfile
import time
import wave
from pathlib import Path

import numpy as np

from dsp21 import SR, read_wav_16k
from model21 import Mimi21Model, decode_mimi21
from train_eval21 import (
    levenshtein_sdi,
    load_manifest,
    make_noise_waveform,
    mix_at_snr,
    run_rust_batch,
    score_dataset,
)


def write_wav_16k(path: Path, x: np.ndarray) -> None:
    pcm = np.clip(np.rint(x * 32767.0), -32768, 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setparams((1, 2, SR, 0, "NONE", "NONE"))
        w.writeframes(pcm.tobytes())


def load_fleurs_jsonl(path: Path) -> list[dict]:
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        rec = json.loads(line)
        rows.append({
            "id": rec["id"],
            "wav_path": Path(rec["wav_path"]),
            "ref": list(rec["ref"]),
            "kind": rec.get("kind", "all"),
            "gender": rec.get("gender", "UNKNOWN"),
        })
    return rows


def run_rust_single_core_chunked(
    rust_bin: Path,
    model_path: Path,
    wav_paths: list[Path],
    extra_flags: list[str] | None = None,
    chunk_size: int = 80,
) -> tuple[list[dict], float, float]:
    """Run mimi21_rust sequentially (strictly 1 CPU core) in argv-safe chunks."""
    out: list[dict] = []
    tot_wall = 0.0
    tot_cpu_ms = 0.0
    tot_dur_ms = 0.0
    for i in range(0, len(wav_paths), chunk_size):
        sub = wav_paths[i : i + chunk_size]
        res, wall = run_rust_batch(rust_bin, model_path, sub, extra_flags=extra_flags)
        out.extend(res)
        tot_wall += wall
        for r in res:
            tot_cpu_ms += float(r.get("cpu_ms", 0.0))
            tot_dur_ms += float(r.get("dur_ms", 0.0))
    xrt_cpu = (tot_dur_ms / max(1e-6, tot_cpu_ms)) if tot_cpu_ms > 0 else 0.0
    xrt_wall = (tot_dur_ms / 1000.0) / max(1e-6, tot_wall)
    return out, xrt_cpu, xrt_wall


def evaluate_mimi21_full(
    model_path: Path,
    rust_bin: Path,
    eval_root: Path,
    fleurs_test_jsonl: Path,
    extra_flags: list[str] | None = None,
    check_parity: bool = True,
) -> dict:
    raw_bytes = model_path.read_bytes()
    gz_bytes = gzip.compress(raw_bytes, compresslevel=9)
    model = Mimi21Model.load_mimi21(model_path) if check_parity else None

    ho = load_manifest(eval_root / "jsut/jsut_heldout.jsonl")
    am = load_manifest(eval_root / "amitaro/amitaro_heldout.jsonl")
    fl = load_fleurs_jsonl(fleurs_test_jsonl)

    report: dict = {
        "model_size_bytes": len(raw_bytes),
        "model_size_kb": round(len(raw_bytes) / 1024.0, 2),
        "model_gzip9_bytes": len(gz_bytes),
        "model_gzip9_kb": round(len(gz_bytes) / 1024.0, 2),
        "rust_binary_kb": round(rust_bin.stat().st_size / 1024.0, 1),
        "extra_flags": list(extra_flags or []),
    }

    # 1. JSUT held-out (15 utts)
    ru_ho, xrt_ho_cpu, xrt_ho_wall = run_rust_single_core_chunked(
        rust_bin, model_path, [r["wav_path"] for r in ho], extra_flags=extra_flags
    )
    sc_ho = score_dataset([r["ref"] for r in ho], [r["phones"] for r in ru_ho])
    sc_ho["rust_xrt_1core"] = round(xrt_ho_cpu, 2)
    sc_ho["rust_xrt_wall"] = round(xrt_ho_wall, 2)
    sc_ho["median_lambda"] = round(float(np.median([r["lambda"] for r in ru_ho])), 3)
    if check_parity and model is not None and not extra_flags:
        py_ho = [decode_mimi21(model, read_wav_16k(r["wav_path"]))["phones"] for r in ho]
        sc_ho["py_rust_exact_parity"] = all(p == r["phones"] for p, r in zip(py_ho, ru_ho))
    report["jsut_heldout"] = sc_ho
    print(f"  JSUT held-out: {sc_ho['per_pct']:.2f}% (S={sc_ho['S']} D={sc_ho['D']} I={sc_ho['I']}, {sc_ho['rust_xrt_1core']}x RT)", flush=True)

    # 2. Amitaro 0-shot (15 utts)
    ru_am, xrt_am_cpu, _ = run_rust_single_core_chunked(
        rust_bin, model_path, [r["wav_path"] for r in am], extra_flags=extra_flags
    )
    sc_am = score_dataset([r["ref"] for r in am], [r["phones"] for r in ru_am])
    sc_am["rust_xrt_1core"] = round(xrt_am_cpu, 2)
    sc_am["median_lambda"] = round(float(np.median([r["lambda"] for r in ru_am])), 3)
    sc_am["max_lambda"] = round(float(max(r["lambda"] for r in ru_am)), 3)
    report["amitaro_0shot"] = sc_am
    print(f"  Amitaro 0-shot: {sc_am['per_pct']:.2f}% (S={sc_am['S']} D={sc_am['D']} I={sc_am['I']}, lam_med={sc_am['median_lambda']})", flush=True)

    # 3. Noise stress + Non-speech 30x5s + Sparse 6ph in 5s silence
    ho_wavs = [read_wav_16k(r["wav_path"]) for r in ho]
    with tempfile.TemporaryDirectory() as td:
        td_p = Path(td)
        for key, kind, snr in [
            ("jsut_gust_10db", "gust_motor", 10.0),
            ("jsut_mod17_10db", "modulated_r17", 10.0),
            ("jsut_mod17_0db", "modulated_r17", 0.0),
        ]:
            wpaths = []
            for idx, x in enumerate(ho_wavs):
                n = make_noise_waveform(len(x), kind, 1000 + idx)
                p = td_p / f"{key}_{idx:02d}.wav"
                write_wav_16k(p, mix_at_snr(x, n, snr))
                wpaths.append(p)
            ru_n, _, _ = run_rust_single_core_chunked(rust_bin, model_path, wpaths, extra_flags=extra_flags)
            sc_n = score_dataset([r["ref"] for r in ho], [r["phones"] for r in ru_n])
            if check_parity and model is not None and not extra_flags and key == "jsut_mod17_0db":
                py_n = [decode_mimi21(model, read_wav_16k(p))["phones"] for p in wpaths]
                sc_n["py_rust_exact_parity"] = all(p == r["phones"] for p, r in zip(py_n, ru_n))
            report[key] = sc_n
            print(f"  {key}: {sc_n['per_pct']:.2f}% (S={sc_n['S']} D={sc_n['D']} I={sc_n['I']})", flush=True)

        # Non-speech 30 x 5s
        ns_paths = []
        for k_i, kind in enumerate(["white", "pure_tone", "impulse_clicks", "gust_motor", "modulated_r17"]):
            for rep in range(6):
                x = make_noise_waveform(5 * SR, kind, 5000 + k_i * 100 + rep) * 0.2
                p = td_p / f"ns_{kind}_{rep}.wav"
                write_wav_16k(p, x)
                ns_paths.append(p)
        ru_ns, _, _ = run_rust_single_core_chunked(rust_bin, model_path, ns_paths, extra_flags=extra_flags)
        fired = sum(1 for r in ru_ns if len(r["phones"]) > 0)
        tot_ph = sum(len(r["phones"]) for r in ru_ns)
        report["nonspeech_30x5s"] = {
            "clips": len(ns_paths),
            "false_trigger_clips": fired,
            "total_hallucinated_phones": tot_ph,
        }
        print(f"  Non-speech 30x5s: fired={fired}/30 phones={tot_ph}", flush=True)

        # Sparse 6 phones embedded in 5s silence
        sp_paths = []
        sp_refs = []
        for idx, rec in enumerate(ho):
            x = ho_wavs[idx]
            non_sil = [(s, e, sym) for s, e, sym in rec["segs"] if sym != "sil"]
            take = non_sil[:6]
            s0 = max(0, int(round(take[0][0] * SR)) - 400)
            e0 = min(len(x), int(round(take[-1][1] * SR)) + 400)
            seg = x[s0:e0]
            pad = np.zeros(5 * SR, dtype=np.float64)
            pos = 2 * SR
            end = min(len(pad), pos + len(seg))
            pad[pos:end] = seg[: end - pos]
            p = td_p / f"sparse_{idx:02d}.wav"
            write_wav_16k(p, pad)
            sp_paths.append(p)
            sp_refs.append([sym for _, _, sym in take])
        ru_sp, _, _ = run_rust_single_core_chunked(rust_bin, model_path, sp_paths, extra_flags=extra_flags)
        sc_sp = score_dataset(sp_refs, [r["phones"] for r in ru_sp])
        sc_sp["empty_outputs"] = sum(1 for r in ru_sp if len(r["phones"]) == 0)
        report["sparse_6ph_in_5s_silence"] = sc_sp
        print(f"  Sparse 6ph/5s: {sc_sp['per_pct']:.2f}% (empty={sc_sp['empty_outputs']}/15)", flush=True)

    # 4. Google FLEURS ja_jp locked test (~317 clips, unseen multi-speaker!)
    ru_fl, xrt_fl_cpu, xrt_fl_wall = run_rust_single_core_chunked(
        rust_bin, model_path, [r["wav_path"] for r in fl], extra_flags=extra_flags
    )
    fl_refs = [r["ref"] for r in fl]
    fl_hyps = [r["phones"] for r in ru_fl]
    sc_fl = score_dataset(fl_refs, fl_hyps)
    sc_fl["rust_xrt_1core"] = round(xrt_fl_cpu, 2)
    sc_fl["rust_xrt_wall"] = round(xrt_fl_wall, 2)
    sc_fl["median_lambda"] = round(float(np.median([r["lambda"] for r in ru_fl])), 3)
    sc_fl["empty_outputs"] = sum(1 for h in fl_hyps if len(h) == 0)

    # Breakdown by simple/other and MALE/FEMALE
    by_group = {}
    for gname, pred in [
        ("simple", lambda r: r["kind"] == "simple"),
        ("other", lambda r: r["kind"] == "other"),
        ("MALE", lambda r: r["gender"] == "MALE"),
        ("FEMALE", lambda r: r["gender"] == "FEMALE"),
    ]:
        idxs = [i for i, r in enumerate(fl) if pred(r)]
        if idxs:
            sub_sc = score_dataset([fl_refs[i] for i in idxs], [fl_hyps[i] for i in idxs])
            sub_sc["median_lambda"] = round(float(np.median([ru_fl[i]["lambda"] for i in idxs])), 3)
            by_group[gname] = sub_sc
    sc_fl["subgroups"] = by_group

    # Per-clip edit counts (anonymous integer array for paired bootstrap comparison!)
    per_clip_edits = [levenshtein_sdi(r, h)[0] for r, h in zip(fl_refs, fl_hyps)]
    per_clip_lens = [len(r) for r in fl_refs]
    sc_fl["median_clip_per_pct"] = round(
        float(np.median([100.0 * e / max(1, n) for e, n in zip(per_clip_edits, per_clip_lens)])), 3
    )
    sc_fl["max_clip_insertions"] = max(levenshtein_sdi(r, h)[3] for r, h in zip(fl_refs, fl_hyps))
    report["fleurs_test_locked"] = sc_fl
    report["_fleurs_per_clip_edits"] = per_clip_edits
    report["_fleurs_per_clip_lens"] = per_clip_lens

    print(
        f"  FLEURS test ({sc_fl['utts']} clips, {sc_fl['ref_phones']} phones): "
        f"{sc_fl['per_pct']:.2f}% (S={sc_fl['S']} D={sc_fl['D']} I={sc_fl['I']}, "
        f"MALE={by_group.get('MALE', {}).get('per_pct')}%, "
        f"FEMALE={by_group.get('FEMALE', {}).get('per_pct')}%, "
        f"lam_M={by_group.get('MALE', {}).get('median_lambda')}, "
        f"lam_F={by_group.get('FEMALE', {}).get('median_lambda')}, "
        f"{sc_fl['rust_xrt_1core']}x RT)",
        flush=True,
    )
    return report


def _hubert_worker(args_tuple: tuple) -> list[tuple[list[str], float, float]]:
    onnx_path, id2tok, blank_id, wav_paths = args_tuple
    import onnxruntime as ort

    skip_toks = {"PAD", "UNK", "SOS", "EOS", "pau", "sil"}
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 1
    opts.inter_op_num_threads = 1
    sess = ort.InferenceSession(str(onnx_path), sess_options=opts, providers=["CPUExecutionProvider"])
    in_name = sess.get_inputs()[0].name
    out: list[tuple[list[str], float, float]] = []
    for wp in wav_paths:
        x = read_wav_16k(wp).astype(np.float32)
        dur = len(x) / float(SR)
        t0 = time.perf_counter()
        mu = float(x.mean())
        sd = float(np.sqrt(np.mean((x - mu) ** 2) + 1e-7))
        xn = ((x - mu) / sd)[None, :]
        logits = sess.run(None, {in_name: xn})[0][0]
        ids = np.argmax(logits, axis=-1).tolist()
        dt = time.perf_counter() - t0
        out_ph = []
        prev = None
        for idx in ids:
            if idx != prev and idx != blank_id:
                tok = id2tok.get(idx, "")
                if tok and tok not in skip_toks:
                    if tok == "I":
                        tok = "i"
                    elif tok == "U":
                        tok = "u"
                    out_ph.append(tok)
            prev = idx
        out.append((out_ph, dur, dt))
    return out


def evaluate_hubert_fleurs(
    onnx_path: Path,
    vocab_path: Path,
    fleurs_test_jsonl: Path,
    workers: int = 4,
) -> dict:
    """Run live 122 MB HuBERT Phoneme CTC on the exact FLEURS locked test split."""
    from concurrent.futures import ProcessPoolExecutor

    fl = load_fleurs_jsonl(fleurs_test_jsonl)
    vocab_raw = json.loads(vocab_path.read_text(encoding="utf-8"))
    id2tok = {int(v): k for k, v in vocab_raw.items()}
    blank_id = int(vocab_raw["PAD"])

    wav_paths = [r["wav_path"] for r in fl]
    # Measure strict solo 1-core speed on 20 evenly-spaced clips (no contention)
    cal_idx = list(range(0, len(wav_paths), max(1, len(wav_paths) // 20)))[:20]
    cal_res = _hubert_worker((str(onnx_path), id2tok, blank_id, [wav_paths[i] for i in cal_idx]))
    cal_dur = sum(d for _, d, _ in cal_res)
    cal_cpu = sum(t for _, _, t in cal_res)
    xrt_1core = cal_dur / max(1e-6, cal_cpu)

    # Decode all 319 clips deterministically across `workers` 1-thread ONNX sessions
    n = len(wav_paths)
    chunk = (n + workers - 1) // workers
    tasks = [
        (str(onnx_path), id2tok, blank_id, wav_paths[i : i + chunk])
        for i in range(0, n, chunk)
    ]
    hyps: list[list[str]] = []
    tot_dur = 0.0
    tot_cpu = 0.0
    with ProcessPoolExecutor(max_workers=workers) as ex:
        for part in ex.map(_hubert_worker, tasks):
            for ph, dur, dt in part:
                hyps.append(ph)
                tot_dur += dur
                tot_cpu += dt

    fl_refs = [r["ref"] for r in fl]
    sc = score_dataset(fl_refs, hyps)
    sc["model_size_mb"] = round(onnx_path.stat().st_size / (1024.0 * 1024.0), 2)
    sc["xrt_1core"] = round(xrt_1core, 2)
    sc["total_audio_sec"] = round(tot_dur, 1)
    sc["total_cpu_sec_sum"] = round(tot_cpu, 1)
    per_clip_edits = [levenshtein_sdi(r, h)[0] for r, h in zip(fl_refs, hyps)]
    per_clip_lens = [len(r) for r in fl_refs]
    sc["median_clip_per_pct"] = round(
        float(np.median([100.0 * e / max(1, n) for e, n in zip(per_clip_edits, per_clip_lens)])), 3
    )
    sc["max_clip_insertions"] = max(levenshtein_sdi(r, h)[3] for r, h in zip(fl_refs, hyps))
    by_group = {}
    for gname, pred in [
        ("simple", lambda r: r["kind"] == "simple"),
        ("other", lambda r: r["kind"] == "other"),
        ("MALE", lambda r: r["gender"] == "MALE"),
        ("FEMALE", lambda r: r["gender"] == "FEMALE"),
    ]:
        idxs = [i for i, r in enumerate(fl) if pred(r)]
        if idxs:
            by_group[gname] = score_dataset([fl_refs[i] for i in idxs], [hyps[i] for i in idxs])
    sc["subgroups"] = by_group
    sc["_fleurs_per_clip_edits"] = per_clip_edits
    print(
        f"  [HuBERT 122 MB ONNX] FLEURS test ({sc['utts']} clips): "
        f"{sc['per_pct']:.2f}% (S={sc['S']} D={sc['D']} I={sc['I']}, "
        f"MALE={by_group.get('MALE', {}).get('per_pct')}%, "
        f"FEMALE={by_group.get('FEMALE', {}).get('per_pct')}%, "
        f"{sc['xrt_1core']}x RT 1-core)",
        flush=True,
    )
    return sc


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", type=Path)
    ap.add_argument("--rust-bin", type=Path, default=Path("rust_r21/target/release/mimi21_rust"))
    ap.add_argument("--eval-root", type=Path, default=Path("/home/antigravity/mimi_work/private_eval/corpora"))
    ap.add_argument(
        "--fleurs-test",
        type=Path,
        default=Path("/home/antigravity/mimi_work/private_eval/full_corpora/prepared/fleurs_test_locked.jsonl"),
    )
    ap.add_argument("--out-json", type=Path, required=True)
    ap.add_argument("--extra-flag", action="append", default=[])
    ap.add_argument("--no-parity", action="store_true")
    ap.add_argument("--hubert-fleurs", action="store_true")
    ap.add_argument(
        "--hubert-onnx",
        type=Path,
        default=Path("/home/antigravity/.cache/genesis-quickstart/ctc/phoneme_ctc.onnx"),
    )
    ap.add_argument(
        "--hubert-vocab",
        type=Path,
        default=Path("/home/antigravity/.cache/genesis-quickstart/ctc/vocab.json"),
    )
    args = ap.parse_args()

    if args.hubert_fleurs:
        res = evaluate_hubert_fleurs(args.hubert_onnx, args.hubert_vocab, args.fleurs_test)
    else:
        assert args.model is not None, "--model is required"
        res = evaluate_mimi21_full(
            args.model,
            args.rust_bin,
            args.eval_root,
            args.fleurs_test,
            extra_flags=args.extra_flag,
            check_parity=not args.no_parity,
        )
    args.out_json.parent.mkdir(parents=True, exist_ok=True)
    args.out_json.write_text(json.dumps(res, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
