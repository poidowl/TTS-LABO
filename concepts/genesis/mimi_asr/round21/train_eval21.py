"""Training, deterministic noise synthesis, and evaluation helpers for MIMI R21."""

from __future__ import annotations

import json
import subprocess
import time
from pathlib import Path
import numpy as np

from dsp21 import SR
from model21 import norm_phone


def load_manifest(path: Path) -> list[dict]:
    """Load private evaluation JSONL manifest (48 kHz start_sample/end_sample)."""
    base = path.parent
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        rec = json.loads(line)
        wav_path = base / rec["wav_path"]
        sr_ref = float(rec.get("sample_rate", 48000))
        segs = []
        ref = []
        for ph in rec["phones"]:
            sym = norm_phone(str(ph["symbol"]))
            s = float(ph["start_sample"]) / sr_ref
            e = float(ph["end_sample"]) / sr_ref
            segs.append((s, e, sym))
            if sym != "sil":
                ref.append(sym)
        rows.append({"wav_path": wav_path, "segs": segs, "ref": ref})
    return rows


def levenshtein_sdi(ref: list[str], hyp: list[str]) -> tuple[int, int, int, int]:
    """Return (edits, S, D, I)."""
    n, m = len(ref), len(hyp)
    dp = np.zeros((n + 1, m + 1), dtype=np.int32)
    op = np.zeros((n + 1, m + 1), dtype=np.int8)  # 0=eq, 1=sub, 2=del, 3=ins
    for i in range(1, n + 1):
        dp[i, 0] = i
        op[i, 0] = 2
    for j in range(1, m + 1):
        dp[0, j] = j
        op[0, j] = 3
    for i in range(1, n + 1):
        ri = ref[i - 1]
        for j in range(1, m + 1):
            cost_s = dp[i - 1, j - 1] + (0 if ri == hyp[j - 1] else 1)
            cost_d = dp[i - 1, j] + 1
            cost_i = dp[i, j - 1] + 1
            if cost_s <= cost_d and cost_s <= cost_i:
                dp[i, j] = cost_s
                op[i, j] = 0 if ri == hyp[j - 1] else 1
            elif cost_d <= cost_i:
                dp[i, j] = cost_d
                op[i, j] = 2
            else:
                dp[i, j] = cost_i
                op[i, j] = 3
    i, j = n, m
    S = D = I = 0
    while i > 0 or j > 0:
        code = int(op[i, j])
        if code == 0:
            i -= 1
            j -= 1
        elif code == 1:
            S += 1
            i -= 1
            j -= 1
        elif code == 2:
            D += 1
            i -= 1
        else:
            I += 1
            j -= 1
    return S + D + I, S, D, I


def score_dataset(refs: list[list[str]], hyps: list[list[str]]) -> dict:
    tot_ref = tot_ed = tot_s = tot_d = tot_i = 0
    for r, h in zip(refs, hyps):
        ed, s, d, ins = levenshtein_sdi(r, h)
        tot_ref += len(r)
        tot_ed += ed
        tot_s += s
        tot_d += d
        tot_i += ins
    per = (100.0 * tot_ed / tot_ref) if tot_ref > 0 else 0.0
    return {
        "utts": len(refs),
        "ref_phones": tot_ref,
        "edits": tot_ed,
        "S": tot_s,
        "D": tot_d,
        "I": tot_i,
        "per_pct": round(per, 3),
    }


def make_noise_waveform(n_samples: int, kind: str, seed: int) -> np.ndarray:
    """Deterministic noise waveforms matching Round 17 / 20 stress suites."""
    rng = np.random.default_rng(seed)
    t = np.arange(n_samples, dtype=np.float64) / float(SR)
    if kind == "white":
        out = rng.standard_normal(n_samples)
    elif kind == "pure_tone":
        f = 240.0 + (seed % 7) * 90.0
        out = np.sin(2.0 * np.pi * f * t) + 0.15 * np.sin(2.0 * np.pi * 2.0 * f * t)
    elif kind == "impulse_clicks":
        out = np.zeros(n_samples, dtype=np.float64)
        for pos in range(SR // 2, n_samples, SR // 2):
            if pos + 8 < n_samples:
                out[pos : pos + 8] = np.array([1.0, -0.8, 0.5, -0.3, 0.2, -0.1, 0.05, -0.02])
    elif kind == "gust_motor":
        w = rng.standard_normal(n_samples)
        y = np.zeros(n_samples, dtype=np.float64)
        a = 0.95
        acc = 0.0
        for i in range(n_samples):
            acc = a * acc + (1.0 - a) * w[i]
            y[i] = acc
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


def mix_at_snr(clean: np.ndarray, noise: np.ndarray, snr_db: float) -> np.ndarray:
    s_rms = float(np.sqrt(np.mean(clean * clean) + 1e-12))
    n_rms = float(np.sqrt(np.mean(noise * noise) + 1e-12))
    scale = (s_rms / max(1e-12, n_rms)) * (10.0 ** (-snr_db / 20.0))
    return np.clip(clean + scale * noise, -0.99, 0.99)


def run_rust_batch(
    rust_bin: Path,
    model_path: Path,
    wav_paths: list[Path],
    extra_flags: list[str] | None = None,
) -> tuple[list[dict], float]:
    cmd = [str(rust_bin), str(model_path)] + list(extra_flags or []) + [str(p) for p in wav_paths]
    t0 = time.perf_counter()
    proc = subprocess.run(cmd, capture_output=True, text=True, check=True)
    wall = time.perf_counter() - t0
    out = [json.loads(line) for line in proc.stdout.splitlines() if line.strip()]
    return out, wall
