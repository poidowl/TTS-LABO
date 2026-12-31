"""Comprehensive full-corpus benchmark & dev-tuning suite for MIMI R22.

Evaluates a `.mimi22` model via the zero-dependency Rust engine (`mimi22_rust`) on:
  1. JSUT held-out (15 utts, 1,075 phones) + clean Python/Rust bit-exact parity
  2. Amitaro 0-shot (15 utts, 764 phones, unseen high-pitched voice)
  3. +10 dB gust_motor, +10 dB modulated_r17, 0 dB modulated_r17 (+ 0 dB parity!)
  4. Non-speech 30 x 5s stress test (white, pure_tone, impulse_clicks, gust_motor, mod_r17)
  5. Sparse 6 phones embedded in 5s silence (15 utts)
  6. Google FLEURS ja_jp locked test (319 clips, 36,895 phones: all / simple / other / MALE / FEMALE)
  7. Optional `--fleurs-only` + `--workers 4` (temp-file stdout, zero 64 KB pipe deadlock) for fast ablations!
  8. Optional `--dev-only` for strict split-hygiene calibration on `jsut_dev` + `fleurs_dev` ONLY!

All outputs contain ONLY anonymous aggregate counts and timings (never audio, transcripts,
or individual phone sequences).
"""

from __future__ import annotations

import argparse
import gzip
import json
import subprocess
import sys
import tempfile
import time
import wave
from pathlib import Path

import numpy as np

_R21_DIR = Path(__file__).resolve().parent.parent / "round21"
if str(_R21_DIR) not in sys.path:
    sys.path.insert(0, str(_R21_DIR))

from train_eval21 import (  # noqa: E402
    levenshtein_sdi,
    load_manifest,
    make_noise_waveform,
    mix_at_snr,
    score_dataset,
)

from dsp22 import SR, read_wav_16k  # noqa: E402
from model22 import Mimi22Model, decode_mimi22  # noqa: E402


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
    """Run mimi22_rust sequentially (strictly 1 CPU core) in argv-safe chunks."""
    out: list[dict] = []
    tot_wall = 0.0
    tot_cpu_ms = 0.0
    tot_dur_ms = 0.0
    flags = list(extra_flags or [])
    for i in range(0, len(wav_paths), chunk_size):
        sub = wav_paths[i : i + chunk_size]
        cmd = [str(rust_bin), str(model_path)] + flags + [str(p) for p in sub]
        t0 = time.perf_counter()
        proc = subprocess.run(cmd, capture_output=True, text=True, check=True)
        tot_wall += time.perf_counter() - t0
        lines = [json.loads(ln) for ln in proc.stdout.splitlines() if ln.strip()]
        assert len(lines) == len(sub), f"expected {len(sub)} lines, got {len(lines)}"
        out.extend(lines)
        for r in lines:
            tot_cpu_ms += float(r.get("cpu_ms", 0.0))
            tot_dur_ms += float(r.get("dur_ms", 0.0))
    xrt_cpu = (tot_dur_ms / max(1e-6, tot_cpu_ms)) if tot_cpu_ms > 0 else 0.0
    xrt_wall = (tot_dur_ms / 1000.0) / max(1e-6, tot_wall)
    return out, xrt_cpu, xrt_wall


def run_rust_parallel(
    rust_bin: Path,
    model_path: Path,
    wav_paths: list[Path],
    extra_flags: list[str] | None = None,
    workers: int = 4,
) -> tuple[list[dict], float]:
    """Non-blocking parallel Rust runner using per-worker temp files (avoids 64 KB pipe deadlock)."""
    if workers <= 1 or len(wav_paths) <= 4:
        res, xrt_cpu, _ = run_rust_single_core_chunked(rust_bin, model_path, wav_paths, extra_flags=extra_flags)
        return res, xrt_cpu
    flags = list(extra_flags or [])
    n = len(wav_paths)
    k = min(workers, n)
    chunk = (n + k - 1) // k
    with tempfile.TemporaryDirectory() as td:
        td_p = Path(td)
        procs, out_files = [], []
        for ci, i in enumerate(range(0, n, chunk)):
            sub = wav_paths[i : i + chunk]
            of = td_p / f"w_{ci}.jsonl"
            out_files.append(of)
            fp = of.open("w", encoding="utf-8")
            cmd = [str(rust_bin), str(model_path)] + flags + [str(p) for p in sub]
            procs.append((subprocess.Popen(cmd, stdout=fp, stderr=subprocess.PIPE, text=True), fp))
        for p, fp in procs:
            _, stderr = p.communicate()
            fp.close()
            if p.returncode != 0:
                raise RuntimeError(f"mimi22_rust failed ({p.returncode}): {stderr[:300]}")
        out: list[dict] = []
        for of in out_files:
            for ln in of.read_text(encoding="utf-8").splitlines():
                if ln.strip():
                    out.append(json.loads(ln))
    assert len(out) == n
    tot_cpu = sum(float(r.get("cpu_ms", 0.0)) for r in out)
    tot_dur = sum(float(r.get("dur_ms", 0.0)) for r in out)
    return out, (tot_dur / max(1e-6, tot_cpu)) if tot_cpu > 0 else 0.0


def score_fleurs_rows(fl: list[dict], ru_fl: list[dict], xrt_cpu: float, xrt_wall: float) -> tuple[dict, list[int], list[int]]:
    fl_refs = [r["ref"] for r in fl]
    fl_hyps = [r["phones"] for r in ru_fl]
    sc_fl = score_dataset(fl_refs, fl_hyps)
    sc_fl["rust_xrt_1core"] = round(xrt_cpu, 2)
    sc_fl["rust_xrt_wall"] = round(xrt_wall, 2)
    sc_fl["median_lambda"] = round(float(np.median([r["lambda"] for r in ru_fl])), 3)
    sc_fl["empty_outputs"] = sum(1 for h in fl_hyps if len(h) == 0)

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

    per_clip_edits = [levenshtein_sdi(r, h)[0] for r, h in zip(fl_refs, fl_hyps)]
    per_clip_lens = [len(r) for r in fl_refs]
    sc_fl["median_clip_per_pct"] = round(
        float(np.median([100.0 * e / max(1, n) for e, n in zip(per_clip_edits, per_clip_lens)])), 3
    )
    sc_fl["max_clip_insertions"] = max(levenshtein_sdi(r, h)[3] for r, h in zip(fl_refs, fl_hyps))
    return sc_fl, per_clip_edits, per_clip_lens


def evaluate_mimi22_full(
    model_path: Path,
    rust_bin: Path,
    eval_root: Path,
    fleurs_test_jsonl: Path,
    *,
    extra_flags: list[str] | None = None,
    check_parity: bool = True,
    fleurs_only: bool = False,
    skip_fleurs: bool = False,
    workers: int = 1,
) -> dict:
    raw_bytes = model_path.read_bytes()
    gz_bytes = gzip.compress(raw_bytes, compresslevel=9)
    model = Mimi22Model.load_mimi22(model_path) if (check_parity and not fleurs_only) else None

    report: dict = {
        "model_size_bytes": len(raw_bytes),
        "model_size_kb": round(len(raw_bytes) / 1024.0, 2),
        "model_size_mb": round(len(raw_bytes) / (1024.0 * 1024.0), 3),
        "model_gzip9_bytes": len(gz_bytes),
        "model_gzip9_kb": round(len(gz_bytes) / 1024.0, 2),
        "model_gzip9_mb": round(len(gz_bytes) / (1024.0 * 1024.0), 3),
        "rust_binary_kb": round(rust_bin.stat().st_size / 1024.0, 1),
        "extra_flags": list(extra_flags or []),
    }

    if not fleurs_only:
        ho = load_manifest(eval_root / "jsut/jsut_heldout.jsonl")
        am = load_manifest(eval_root / "amitaro/amitaro_heldout.jsonl")

        # 1. JSUT held-out (15 utts)
        ru_ho, xrt_ho_cpu, xrt_ho_wall = run_rust_single_core_chunked(
            rust_bin, model_path, [r["wav_path"] for r in ho], extra_flags=extra_flags
        )
        sc_ho = score_dataset([r["ref"] for r in ho], [r["phones"] for r in ru_ho])
        sc_ho["rust_xrt_1core"] = round(xrt_ho_cpu, 2)
        sc_ho["rust_xrt_wall"] = round(xrt_ho_wall, 2)
        sc_ho["median_lambda"] = round(float(np.median([r["lambda"] for r in ru_ho])), 3)
        if check_parity and model is not None and not extra_flags:
            py_ho = [decode_mimi22(model, read_wav_16k(r["wav_path"]))["phones"] for r in ho]
            sc_ho["py_rust_exact_parity"] = all(p == r["phones"] for p, r in zip(py_ho, ru_ho))
        report["jsut_heldout"] = sc_ho
        print(
            f"  JSUT held-out: {sc_ho['per_pct']:.2f}% (S={sc_ho['S']} D={sc_ho['D']} I={sc_ho['I']}, "
            f"{sc_ho['rust_xrt_1core']}x RT, parity={sc_ho.get('py_rust_exact_parity')})",
            flush=True,
        )

        # 2. Amitaro 0-shot (15 utts)
        ru_am, xrt_am_cpu, _ = run_rust_single_core_chunked(
            rust_bin, model_path, [r["wav_path"] for r in am], extra_flags=extra_flags
        )
        sc_am = score_dataset([r["ref"] for r in am], [r["phones"] for r in ru_am])
        sc_am["rust_xrt_1core"] = round(xrt_am_cpu, 2)
        sc_am["median_lambda"] = round(float(np.median([r["lambda"] for r in ru_am])), 3)
        sc_am["max_lambda"] = round(float(max(r["lambda"] for r in ru_am)), 3)
        report["amitaro_0shot"] = sc_am
        print(
            f"  Amitaro 0-shot: {sc_am['per_pct']:.2f}% (S={sc_am['S']} D={sc_am['D']} I={sc_am['I']}, "
            f"lam_med={sc_am['median_lambda']})",
            flush=True,
        )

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
                    py_n = [decode_mimi22(model, read_wav_16k(p))["phones"] for p in wpaths]
                    sc_n["py_rust_exact_parity"] = all(p == r["phones"] for p, r in zip(py_n, ru_n))
                report[key] = sc_n
                print(
                    f"  {key}: {sc_n['per_pct']:.2f}% (S={sc_n['S']} D={sc_n['D']} I={sc_n['I']}, "
                    f"parity={sc_n.get('py_rust_exact_parity')})",
                    flush=True,
                )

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

            sp_paths, sp_refs = [], []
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

    # 4. Google FLEURS ja_jp locked test (319 clips, 36,895 phones)
    if not skip_fleurs:
        fl = load_fleurs_jsonl(fleurs_test_jsonl)
        if workers > 1:
            t0 = time.perf_counter()
            ru_fl, xrt_fl_cpu = run_rust_parallel(
                rust_bin, model_path, [r["wav_path"] for r in fl], extra_flags=extra_flags, workers=workers
            )
            tot_dur = sum(float(r.get("dur_ms", 0.0)) for r in ru_fl) / 1000.0
            xrt_fl_wall = tot_dur / max(1e-6, time.perf_counter() - t0)
        else:
            ru_fl, xrt_fl_cpu, xrt_fl_wall = run_rust_single_core_chunked(
                rust_bin, model_path, [r["wav_path"] for r in fl], extra_flags=extra_flags
            )
        sc_fl, per_clip_edits, per_clip_lens = score_fleurs_rows(fl, ru_fl, xrt_fl_cpu, xrt_fl_wall)
        by_group = sc_fl["subgroups"]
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
            f"{sc_fl['rust_xrt_1core']}x RT 1-core)",
            flush=True,
        )
    return report


def evaluate_dev_only(
    model_path: Path,
    rust_bin: Path,
    eval_root: Path,
    fleurs_dev_jsonl: Path,
    extra_flags: list[str] | None = None,
    workers: int = 4,
) -> dict:
    """Strict split-hygiene evaluation on `jsut_dev` + `fleurs_dev` ONLY."""
    jd = load_manifest(eval_root / "jsut/jsut_dev.jsonl")
    fd = load_fleurs_jsonl(fleurs_dev_jsonl)
    ru_jd, _ = run_rust_parallel(rust_bin, model_path, [r["wav_path"] for r in jd], extra_flags=extra_flags, workers=workers)
    ru_fd, xrt_fd = run_rust_parallel(rust_bin, model_path, [r["wav_path"] for r in fd], extra_flags=extra_flags, workers=workers)
    sc_jd = score_dataset([r["ref"] for r in jd], [r["phones"] for r in ru_jd])
    sc_fd = score_dataset([r["ref"] for r in fd], [r["phones"] for r in ru_fd])
    return {"jsut_dev": sc_jd, "fleurs_dev": sc_fd, "xrt_1core": round(xrt_fd, 2)}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", type=Path, required=True)
    ap.add_argument(
        "--rust-bin",
        type=Path,
        default=Path(__file__).resolve().parent / "rust_r22/target/release/mimi22_rust",
    )
    ap.add_argument("--eval-root", type=Path, default=Path("/home/antigravity/mimi_work/private_eval/corpora"))
    ap.add_argument(
        "--fleurs-test",
        type=Path,
        default=Path("/home/antigravity/mimi_work/private_eval/full_corpora/prepared/fleurs_test_locked.jsonl"),
    )
    ap.add_argument(
        "--fleurs-dev",
        type=Path,
        default=Path("/home/antigravity/mimi_work/private_eval/full_corpora/prepared/fleurs_dev_clean.jsonl"),
    )
    ap.add_argument("--out-json", type=Path)
    ap.add_argument("--extra-flag", action="append", default=[])
    ap.add_argument("--no-parity", action="store_true")
    ap.add_argument("--fleurs-only", action="store_true")
    ap.add_argument("--skip-fleurs", action="store_true")
    ap.add_argument("--dev-only", action="store_true")
    ap.add_argument("--workers", type=int, default=1)
    args = ap.parse_args()

    if args.dev_only:
        res = evaluate_dev_only(
            args.model, args.rust_bin, args.eval_root, args.fleurs_dev,
            extra_flags=args.extra_flag, workers=max(1, args.workers),
        )
        print(
            f"[DEV] flags={args.extra_flag} JSUT_dev={res['jsut_dev']['per_pct']:.2f}% "
            f"(S={res['jsut_dev']['S']} D={res['jsut_dev']['D']} I={res['jsut_dev']['I']}) | "
            f"FLEURS_dev={res['fleurs_dev']['per_pct']:.2f}% "
            f"(S={res['fleurs_dev']['S']} D={res['fleurs_dev']['D']} I={res['fleurs_dev']['I']}) "
            f"[{res['xrt_1core']}x RT]",
            flush=True,
        )
    else:
        res = evaluate_mimi22_full(
            args.model,
            args.rust_bin,
            args.eval_root,
            args.fleurs_test,
            extra_flags=args.extra_flag,
            check_parity=not args.no_parity,
            fleurs_only=args.fleurs_only,
            skip_fleurs=args.skip_fleurs,
            workers=max(1, args.workers),
        )
    if args.out_json is not None:
        args.out_json.parent.mkdir(parents=True, exist_ok=True)
        args.out_json.write_text(json.dumps(res, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
