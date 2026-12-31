"""Train MIMI R20 strictly on JSUT train (45 utts) and run 5-suite + Leave-One-Out ablations.

Zero audio, zero transcripts, zero model weights are written inside the Git repository.
"""

from __future__ import annotations

import gzip
import json
import math
import subprocess
import sys
import time
from pathlib import Path
import numpy as np

from dsp20 import SR, read_wav_16k
from model20 import Mimi20Model, decode_mimi20, norm_phone, train_mimi20


def load_manifest(manifest_path: str | Path) -> list[dict]:
    fp = Path(manifest_path)
    base = fp.parent
    out = []
    for line in fp.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        r = json.loads(line)
        wav_path = base / r["wav_path"]
        segs = []
        for ph in r["phones"]:
            s_s = ph["start_sample"] / 48000.0
            e_s = ph["end_sample"] / 48000.0
            segs.append((s_s, e_s, ph["symbol"]))
        ref = [norm_phone(sym) for _, _, sym in segs if norm_phone(sym) != "sil"]
        out.append({"id": r["recording_id"], "wav_path": wav_path, "segs": segs, "ref": ref})
    return out


def levenshtein_sdi(ref: list[str], hyp: list[str]) -> tuple[int, int, int, int]:
    """Return (edits, S, D, I) via exact DP."""
    n, m = len(ref), len(hyp)
    dp = [[(0, 0, 0, 0)] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        dp[i][0] = (i, 0, i, 0)
    for j in range(1, m + 1):
        dp[0][j] = (j, 0, 0, j)
    for i in range(1, n + 1):
        ri = ref[i - 1]
        for j in range(1, m + 1):
            if ri == hyp[j - 1]:
                dp[i][j] = dp[i - 1][j - 1]
            else:
                e_s, s_s, d_s, i_s = dp[i - 1][j - 1]
                e_d, s_d, d_d, i_d = dp[i - 1][j]
                e_i, s_i, d_i, i_i = dp[i][j - 1]
                c_s = (e_s + 1, s_s + 1, d_s, i_s)
                c_d = (e_d + 1, s_d, d_d + 1, i_d)
                c_i = (e_i + 1, s_i, d_i, i_i + 1)
                dp[i][j] = min(c_s, c_d, c_i, key=lambda t: t[0])
    return dp[n][m]


def score_dataset(refs: list[list[str]], hyps: list[list[str]]) -> dict:
    tot_ref = tot_e = tot_s = tot_d = tot_i = 0
    for r, h in zip(refs, hyps):
        e, s, d, ins = levenshtein_sdi(r, h)
        tot_ref += len(r)
        tot_e += e
        tot_s += s
        tot_d += d
        tot_i += ins
    per = 100.0 * tot_e / max(1, tot_ref)
    return {
        "utts": len(refs),
        "ref_phones": tot_ref,
        "edits": tot_e,
        "S": tot_s,
        "D": tot_d,
        "I": tot_i,
        "per_pct": round(per, 3),
    }


def make_noise_waveform(length: int, kind: str, seed: int) -> np.ndarray:
    """Generate deterministic controlled non-stationary / stationary noise at 16 kHz."""
    rng = np.random.default_rng(seed)
    t = np.arange(length, dtype=np.float64) / float(SR)
    if kind == "modulated_r17":
        # Exact R17 challenge: 320..3000 Hz steady tone + 2.5..7 Hz modulated white noise!
        f_tone = float(rng.uniform(320.0, 3000.0))
        f_mod = float(rng.uniform(2.5, 7.0))
        ph = float(rng.uniform(0.0, 2.0 * math.pi))
        tone = 0.45 * np.sin(2.0 * math.pi * f_tone * t + ph)
        env = 0.55 + 0.45 * np.sin(2.0 * math.pi * f_mod * t + ph * 0.7)
        wn = rng.standard_normal(length) * env
        out = tone + 0.55 * wn
    elif kind == "gust_motor":
        # Low-frequency gust + motor hum harmonics (the worst MIMI R13 noise killer in TRANSITIONS.md!)
        f0 = float(rng.uniform(85.0, 145.0))
        motor = (
            0.55 * np.sin(2.0 * math.pi * f0 * t)
            + 0.30 * np.sin(2.0 * math.pi * 2.0 * f0 * t + 0.4)
            + 0.15 * np.sin(2.0 * math.pi * 3.0 * f0 * t + 1.1)
        )
        # Slow wind gust envelope (0.6..1.8 Hz) + low-pass filtered noise
        wn = rng.standard_normal(length)
        # Simple 5-tap lowpass for pink/brown gust
        gust_n = np.convolve(wn, np.array([0.1, 0.2, 0.4, 0.2, 0.1]), mode="same")
        gust_env = 0.4 + 0.6 * (0.5 + 0.5 * np.sin(2.0 * math.pi * float(rng.uniform(0.6, 1.8)) * t))
        out = 0.45 * motor + 0.85 * gust_n * gust_env
    elif kind == "white":
        out = rng.standard_normal(length)
    elif kind == "pure_tone":
        f0 = float(rng.uniform(400.0, 2400.0))
        out = np.sin(2.0 * math.pi * f0 * t)
    elif kind == "impulse_clicks":
        out = np.zeros(length, dtype=np.float64)
        for idx in rng.integers(160, max(161, length - 160), size=12):
            out[idx : idx + 24] = rng.standard_normal(24) * np.exp(-np.arange(24) / 5.0)
    else:
        out = rng.standard_normal(length)
    rms = math.sqrt(float(np.mean(out * out)) + 1e-12)
    return out / rms


def mix_at_snr(sig: np.ndarray, noise: np.ndarray, snr_db: float, speech_slice: slice | None = None) -> np.ndarray:
    """Mix signal and unit-RMS noise at exact active-region SNR in dB."""
    ref = sig[speech_slice] if speech_slice is not None else sig
    s_rms = math.sqrt(float(np.mean(ref * ref)) + 1e-12)
    n_target = s_rms * (10.0 ** (-snr_db / 20.0))
    return np.clip(sig + noise * n_target, -0.99, 0.99)


def run_rust_batch(rust_bin: Path, model_path: Path, wav_paths: list[Path], flags: list[str] | None = None) -> tuple[list[dict], float]:
    """Run native Rust R20 decoder on a list of WAV files in a single process (1 thread)."""
    cmd = [str(rust_bin), str(model_path)] + (flags or []) + [str(p) for p in wav_paths]
    t0 = time.perf_counter()
    res = subprocess.run(cmd, capture_output=True, text=True, check=True)
    elapsed = time.perf_counter() - t0
    rows = [json.loads(line) for line in res.stdout.splitlines() if line.strip()]
    return rows, elapsed


def main() -> None:
    corpora = Path("/home/antigravity/mimi_work/private_eval/corpora")
    train_rows = load_manifest(corpora / "jsut/jsut_train.jsonl")
    dev_rows = load_manifest(corpora / "jsut/jsut_dev.jsonl")
    jsut_test = load_manifest(corpora / "jsut/jsut_heldout.jsonl")
    amitaro_test = load_manifest(corpora / "amitaro/amitaro_heldout.jsonl")

    print(f"Loading JSUT train ({len(train_rows)} utts)...")
    t0 = time.perf_counter()
    train_data = [(read_wav_16k(r["wav_path"]), r["segs"]) for r in train_rows]
    model = train_mimi20(train_data)
    train_s = time.perf_counter() - t0

    model_path = Path("/tmp/mimi20_jsut.mimi20")
    raw_bytes = model.save_mimi20(model_path)
    gz_bytes = len(gzip.compress(model_path.read_bytes(), compresslevel=9, mtime=0))
    # Verify float16 round-trip load
    model = Mimi20Model.load_mimi20(model_path)
    print(f"Trained in {train_s:.2f}s | vocab={len(model.vocab)} | model={raw_bytes/1024:.1f} KB raw ({gz_bytes/1024:.1f} KB gzip)")

    # Quick dev check
    dev_wavs = [read_wav_16k(r["wav_path"]) for r in dev_rows]
    dev_hyps = [decode_mimi20(model, x)["phones"] for x in dev_wavs]
    print("JSUT dev (10 utts, full R20):", score_dataset([r["ref"] for r in dev_rows], dev_hyps))

    # Held-out JSUT (known speaker) & Amitaro (zero-shot unseen speaker)
    jt_wavs = [read_wav_16k(r["wav_path"]) for r in jsut_test]
    at_wavs = [read_wav_16k(r["wav_path"]) for r in amitaro_test]

    for name, kw in [
        ("R20 Full (all 4 weapons)", dict(use_vessel=True, use_noise=True, use_locus=True, allow_short_20ms=True, use_rank4=True)),
        ("Ablation: -VesselOp^-1", dict(use_vessel=False, use_noise=True, use_locus=True, allow_short_20ms=True, use_rank4=True)),
        ("Ablation: -Locus -20ms", dict(use_vessel=True, use_noise=True, use_locus=False, allow_short_20ms=False, use_rank4=True)),
        ("Ablation: -Rank4 (diag only)", dict(use_vessel=True, use_noise=True, use_locus=True, allow_short_20ms=True, use_rank4=False)),
        ("Ablation: -NoiseGate/MF", dict(use_vessel=True, use_noise=False, use_locus=True, allow_short_20ms=True, use_rank4=True)),
    ]:
        jh = [decode_mimi20(model, x, **kw)["phones"] for x in jt_wavs]
        ah = [decode_mimi20(model, x, **kw) for x in at_wavs]
        js = score_dataset([r["ref"] for r in jsut_test], jh)
        as_ = score_dataset([r["ref"] for r in amitaro_test], [d["phones"] for d in ah])
        lams = [round(d["vessel"]["lambda"], 2) for d in ah]
        print(f"  [{name:28s}] JSUT={js['per_pct']:6.2f}% (S={js['S']} D={js['D']} I={js['I']}) | Amitaro_0shot={as_['per_pct']:6.2f}% (S={as_['S']} D={as_['D']} I={as_['I']}) lam_med={np.median(lams):.2f}")

    # Noise & Sparse-Speech & Non-Speech controls on JSUT held-out!
    for cond_name, snr_db, nkind in [
        ("JSUT +10dB gust_motor", 10.0, "gust_motor"),
        ("JSUT +10dB modulated_r17", 10.0, "modulated_r17"),
        ("JSUT 0dB modulated_r17", 0.0, "modulated_r17"),
    ]:
        noisy_wavs = [mix_at_snr(x, make_noise_waveform(len(x), nkind, 2026 + i), snr_db) for i, x in enumerate(jt_wavs)]
        h_full = [decode_mimi20(model, x, use_noise=True)["phones"] for x in noisy_wavs]
        h_non = [decode_mimi20(model, x, use_noise=False)["phones"] for x in noisy_wavs]
        sf = score_dataset([r["ref"] for r in jsut_test], h_full)
        sn = score_dataset([r["ref"] for r in jsut_test], h_non)
        print(f"  [{cond_name:28s}] Full={sf['per_pct']:6.2f}% (I={sf['I']}) vs -Noise/MF={sn['per_pct']:6.2f}% (I={sn['I']})")

    # Non-speech controls (30 clips: modulated_r17, gust_motor, white, pure_tone, impulse_clicks)
    ns_kinds = ["modulated_r17", "gust_motor", "white", "pure_tone", "impulse_clicks"]
    fp_full = fp_non = 0
    for k_idx, nk in enumerate(ns_kinds):
        for s_i in range(6):
            w = make_noise_waveform(SR * 5, nk, 9000 + k_idx * 100 + s_i) * 0.15
            if decode_mimi20(model, w, use_noise=True)["phones"]:
                fp_full += 1
            if decode_mimi20(model, w, use_noise=False)["phones"]:
                fp_non += 1
    print(f"  [Non-speech 30 clips (5s)    ] Full false triggers={fp_full}/30 vs -NoiseGate={fp_non}/30")

    # Sparse speech: 6-phone clip embedded inside 5s pure digital silence!
    sp_refs, sp_hyps_full, sp_hyps_non = [], [], []
    for i, r in enumerate(jsut_test):
        # Find first 6 consecutive non-sil phones
        non_sil = [(s, e, norm_phone(sym)) for s, e, sym in r["segs"] if norm_phone(sym) != "sil"]
        sub = non_sil[:6]
        s0, e0 = int(sub[0][0] * SR), int(sub[-1][1] * SR)
        clip = jt_wavs[i][s0:e0]
        padded = np.zeros(SR * 5, dtype=np.float64)
        off = SR * 2
        padded[off : off + len(clip)] = clip
        sp_refs.append([p for _, _, p in sub])
        sp_hyps_full.append(decode_mimi20(model, padded, use_noise=True)["phones"])
        sp_hyps_non.append(decode_mimi20(model, padded, use_noise=False)["phones"])
    s_pf = score_dataset(sp_refs, sp_hyps_full)
    s_pn = score_dataset(sp_refs, sp_hyps_non)
    empty_f = sum(1 for h in sp_hyps_full if not h)
    print(f"  [Sparse 6-phone in 5s silence] Full={s_pf['per_pct']:6.2f}% (empty={empty_f}/15) vs -NoiseGate={s_pn['per_pct']:6.2f}%")


if __name__ == "__main__":
    main()
