"""MIMI R22 Pure-DSP Frontend (continuous speech field, discrete warp grid).

100% pure DSP (zero neural weights, zero external audio libraries):
  1. Single continuous physical speech-presence posterior field `p_sp(t) = P_utt * e_sp(t)`
     computed via smooth sigmoids and the explicit 49-tap 120 ms Gaussian kernel
     (replaces binary `speech_mask`, 14/18/24 dB cliffs, and ad-hoc +25.0 walls).
  2. Continuous FS01 periodic/aperiodic Wiener+Harmonic-Comb cleaning.
  3. `v_core`-weighted 1-pass blind `VesselOp^-1` (`lambda in [0.80, 1.32]`)
     with smooth quadratic prior and smooth cavity shrinkage.
  4. Continuous `p_sp`-weighted CMVN DCT-16 + 120 ms Motion DCT-16 + 6 physics + 6 deltas (44 dims)
     and clamped 9-frame ±120 ms splice (`WIN_DIM = 396`), bit-exact with `mimi22_rust`.
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import NamedTuple

import numpy as np

# Reuse verified R21.2 FFT/Mel/F0-Comb primitives and noise-floor percentile tracker
_R21_DIR = Path(__file__).resolve().parent.parent / "round21"
if str(_R21_DIR) not in sys.path:
    sys.path.insert(0, str(_R21_DIR))

from dsp21 import (  # noqa: E402
    DCT_MAT,
    N_CEP,
    N_MELS,
    SR,
    extract_raw_frames,
    read_wav_16k,
    resample_to_16k,
)
from noise21 import track_noise_floor  # noqa: E402
from vessel_norm21 import (  # noqa: E402
    LAMBDA_GRID,
    _TILT_BASIS,
    _TILT_NORM2,
    fit_canonical_vowel_template_iter2,
    warp_mel_spectrum,
)

C_FRAME = 44  # 16 CMVN-DCT + 16 120ms-Motion-DCT + 6 raw physics + 6 short deltas
OFFSETS = (-12, -7, -4, -2, 0, 2, 4, 7, 12)  # ±120 ms (250 ms span)
N_OFFSETS = len(OFFSETS)
WIN_DIM = C_FRAME * N_OFFSETS  # 396

TILT_LIMIT = 2.2
CORE_MIN = 0.05
SPECTRAL_LIMIT = 5.0
CMVN_STD_FLOOR = 0.15
MOTION_RADIUS = 24
MOTION_SIGMA = 12.0
PUTT_FAST_REJECT = 0.15  # Exact fast-exit threshold (non-speech max <= 0.007, speech min >= 0.93)


def _sigmoid(x: np.ndarray | float) -> np.ndarray | float:
    return 1.0 / (1.0 + np.exp(-np.clip(x, -40.0, 40.0)))


def _build_motion_kernel() -> np.ndarray:
    ks = np.arange(-MOTION_RADIUS, MOTION_RADIUS + 1, dtype=np.float64)
    w = np.exp(-0.5 * (ks / MOTION_SIGMA) ** 2)
    return w / np.sum(w)


MOTION_KERNEL = _build_motion_kernel()


def smooth_120ms_clamped(mel: np.ndarray) -> np.ndarray:
    """Symmetric 49-tap Gaussian temporal smoother with edge-clamped padding (bit-exact with Rust)."""
    T, B = mel.shape
    R = MOTION_RADIUS
    out = np.zeros((T, B), dtype=np.float64)
    padded = np.empty((T + 2 * R, B), dtype=np.float64)
    padded[:R] = mel[0]
    padded[R : R + T] = mel
    padded[R + T :] = mel[-1]
    for k in range(2 * R + 1):
        out += float(MOTION_KERNEL[k]) * padded[k : k + T]
    return out


def _conv_zero_pad_1d(arr: np.ndarray, kernel: np.ndarray) -> np.ndarray:
    """Symmetric odd-length 1D convolution with zero padding (bit-exact with Rust)."""
    T = arr.shape[0]
    R = len(kernel) // 2
    out = np.zeros(T, dtype=np.float64)
    padded = np.zeros(T + 2 * R, dtype=np.float64)
    padded[R : R + T] = arr
    for k in range(len(kernel)):
        out += float(kernel[k]) * padded[k : k + T]
    return out


def _delta_1d(arr: np.ndarray) -> np.ndarray:
    """Symmetric ±20 ms 5-tap delta with edge clamping (bit-exact with Rust)."""
    T = arr.shape[0]
    if T == 1:
        return np.zeros_like(arr)
    idx_m2 = np.maximum(0, np.arange(T) - 2)
    idx_m1 = np.maximum(0, np.arange(T) - 1)
    idx_p1 = np.minimum(T - 1, np.arange(T) + 1)
    idx_p2 = np.minimum(T - 1, np.arange(T) + 2)
    return 0.5 * (arr[idx_p1] - arr[idx_m1]) + 0.25 * (arr[idx_p2] - arr[idx_m2])


def _weighted_percentile(vals: np.ndarray, weights: np.ndarray, pct: float) -> float:
    """Continuous weighted quantile (bit-exact mirror of Rust)."""
    n = len(vals)
    if n == 0:
        return 0.0
    w_tot = float(np.sum(weights))
    if w_tot <= 1e-12:
        return float(np.percentile(vals, pct))
    order = np.argsort(vals, kind="mergesort")
    sv = vals[order]
    sw = weights[order]
    target = (pct / 100.0) * w_tot
    acc = 0.0
    for i in range(n):
        acc += float(sw[i])
        if acc >= target:
            return float(sv[i])
    return float(sv[-1])


def analyze_continuous_speech_field(
    mel: np.ndarray,
    mel_comb: np.ndarray,
    log_rms: np.ndarray,
    harm: np.ndarray,
    zcr: np.ndarray,
    burst: np.ndarray,
    *,
    use_noise: bool = True,
    use_comb: bool = True,
) -> dict:
    """Unified continuous physical speech-presence field + FS01 dual-stream Wiener cleaner.

    Zero discrete SNR thresholds (`14/18/24 dB`) and zero binary `speech_mask` dilation patches:
    all gating, comb blending, and Wiener suppression flow from one smooth physical posterior.
    """
    T = mel.shape[0]
    if T < 4:
        return {
            "mel_clean": mel.copy(),
            "v_core": np.zeros(T, dtype=np.float64),
            "p_sp": np.zeros(T, dtype=np.float64),
            "p_utt": 0.0,
            "est_snr_db": 0.0,
            "spec_var": 0.0,
        }

    rms_peak = float(np.max(log_rms))
    max_rms = math.exp(rms_peak)
    noise_floor = track_noise_floor(mel, win_frames=80, stride=10, pct=15.0)
    snr_log = np.maximum(0.0, mel - noise_floor)
    snr_mid = snr_log[:, 2:18].mean(axis=1)
    snr_hi = snr_log[:, 14:24].mean(axis=1)

    lin_p = np.exp(mel - mel.max(axis=1, keepdims=True))
    band_conc = lin_p.max(axis=1) / (lin_p.sum(axis=1) + 1e-12)

    # 1. Single continuous voiced-core posterior v_core(t) in (0, 1)
    v_raw = (
        _sigmoid(4.0 * (log_rms - (rms_peak - 4.2)))
        * _sigmoid(12.0 * (harm - 0.44))
        * _sigmoid(15.0 * (0.68 - band_conc))
        * _sigmoid(5.0 * (snr_mid - 0.85))
    )
    k7 = np.full(7, 1.0 / 7.0, dtype=np.float64)
    v_coh = _conv_zero_pad_1d(v_raw, k7)
    v_core = v_raw * _sigmoid(14.0 * (v_coh - 0.35))

    w_sum = float(np.sum(v_core))
    if w_sum > 1e-6:
        wn = v_core / w_sum
        cm = mel[:, 2:18] - mel[:, 2:18].mean(axis=1, keepdims=True)
        mu = wn @ cm
        var = wn @ ((cm - mu[None, :]) ** 2)
        spec_var = float(np.mean(np.sqrt(np.maximum(var, 0.0))))
        mean_snr = float(wn @ snr_mid)
    else:
        spec_var = 0.0
        mean_snr = 0.0

    est_snr_db = mean_snr * 4.343
    p_utt = float(
        _sigmoid(2.0 * (w_sum - 3.5))
        * _sigmoid(22.0 * (spec_var - 0.72))
        * _sigmoid(8.0 * (mean_snr - 1.00))
        * _sigmoid(8.0 * (math.log(max(max_rms, 1e-9)) - math.log(1.5e-3)))
    )

    # 2. Continuous frame-level speech presence p_sp(t) = P_utt * e_sp(t)
    v_soft = (
        _sigmoid(4.0 * (log_rms - (rms_peak - 4.2)))
        * _sigmoid(10.0 * (harm - 0.32))
        * _sigmoid(12.0 * (0.72 - band_conc))
        * _sigmoid(5.0 * (snr_mid - 0.55))
    )
    aper_ev = (
        _sigmoid(4.0 * (log_rms - (rms_peak - 4.2)))
        * _sigmoid(6.0 * (snr_hi - 1.0))
        * (1.0 - (1.0 - _sigmoid(10.0 * (zcr - 0.22))) * (1.0 - _sigmoid(6.0 * (burst - 0.50))))
    )
    ev = v_core + 0.55 * v_soft + 0.45 * aper_ev
    env = _conv_zero_pad_1d(ev, MOTION_KERNEL)
    e_sp = 1.0 - np.exp(-16.0 * env)

    if not use_noise:
        # Ablation mode: disable noise cleaner & speech-presence marginalization
        p_sp_ab = _sigmoid(4.0 * (log_rms - (rms_peak - 3.5)))
        return {
            "mel_clean": mel.copy(),
            "v_core": v_core,
            "p_sp": p_sp_ab,
            "p_utt": 1.0 if max_rms >= 1.5e-3 else 0.0,
            "est_snr_db": est_snr_db,
            "spec_var": spec_var,
        }

    p_sp = p_utt * e_sp

    # 3. Continuous FS01 Periodic/Aperiodic Wiener + Harmonic-Comb Cleaner (zero SNR cliffs)
    noise_w = float(_sigmoid((18.0 - est_snr_db) / 4.0))
    if use_comb:
        comb_w = 0.65 * noise_w * _sigmoid(10.0 * (harm - 0.44))
        mel_base = (1.0 - comb_w[:, None]) * mel + comb_w[:, None] * mel_comb
    else:
        mel_base = mel.copy()

    fast_floor_hi = track_noise_floor(mel_base[:, 12:], win_frames=15, stride=5, pct=20.0)
    snr_eff = snr_log.copy()
    snr_eff[:, 12:] = np.maximum(snr_log[:, 12:], np.maximum(0.0, mel_base[:, 12:] - fast_floor_hi))

    snr_s = snr_eff.copy()
    if T > 2:
        snr_s[1:-1] = 0.25 * snr_eff[:-2] + 0.50 * snr_eff[1:-1] + 0.25 * snr_eff[2:]

    sub_strength = 0.72 * noise_w
    aper_burst = _sigmoid(10.0 * (burst - 0.45)) * _sigmoid(10.0 * (0.40 - harm))
    prot = np.ones((T, N_MELS), dtype=np.float64)
    prot[:, 12:] = 1.0 - 0.45 * aper_burst[:, None]
    # Mathematically guaranteed gain in [0.28, 1.0] everywhere (no hard clamp needed)
    gain_lin = 1.0 - sub_strength * np.exp(-snr_s) * prot
    mel_clean = mel_base + np.log(gain_lin)

    return {
        "mel_clean": mel_clean,
        "v_core": v_core,
        "p_sp": p_sp,
        "p_utt": p_utt,
        "est_snr_db": est_snr_db,
        "spec_var": spec_var,
    }


class VesselTrial(NamedTuple):
    lam: float
    score: float
    alpha: float
    base: np.ndarray
    raw_alpha: float
    weight: np.ndarray
    offset: float


def vessel_grid(vm: np.ndarray, wn: np.ndarray, canon_mu: np.ndarray, canon_std: np.ndarray):
    """The same 27 objectives used for inference and for warp sensitivity analysis."""
    band_w = np.ones(N_MELS, dtype=np.float64)
    band_w[2:18] = 1.6
    w_tot = band_w / (canon_std * canon_std + 0.5)

    for lam in LAMBDA_GRID:
        lf = float(lam)
        wv = warp_mel_spectrum(vm, lf)
        cent = wv - wv.mean(axis=1, keepdims=True)
        mu_u = wn @ cent
        std_u = np.maximum(np.sqrt(np.maximum(wn @ ((cent - mu_u[None, :]) ** 2), 0.0)), 0.25)
        raw_alpha = np.dot(mu_u - canon_mu, _TILT_BASIS) / _TILT_NORM2
        alpha = float(np.clip(raw_alpha, -TILT_LIMIT, TILT_LIMIT))
        diff = (mu_u - canon_mu) - alpha * _TILT_BASIS
        diff -= diff.mean()
        mc = float(np.mean(w_tot * diff * diff))
        vc = float(np.mean(band_w * np.log(std_u / canon_std) ** 2))
        # Smooth quadratic prior on (lambda - 1)^2
        variance, prior = 0.50 * vc, 0.55 * (lf - 1.0) ** 2
        yield VesselTrial(lf, mc + variance + prior, alpha, mu_u - canon_mu,
                          raw_alpha, w_tot, variance + prior)


def apply_continuous_vessel_inv(
    mel_clean: np.ndarray,
    v_core: np.ndarray,
    p_sp: np.ndarray,
    canon_mu: np.ndarray,
    canon_std: np.ndarray,
    *,
    enabled: bool = True,
    profile_static: bool = False,
) -> tuple[np.ndarray, dict]:
    """R22 blind normalization. For the controlled study only, profile out a
    time-constant per-band response. The remaining cost is trial.offset.
    """
    T = mel_clean.shape[0]
    idx = np.flatnonzero(v_core >= CORE_MIN)
    if (not enabled) or len(idx) < 4:
        w = p_sp if float(np.sum(p_sp)) >= 4.0 else np.ones(T, dtype=np.float64)
        c0 = float(np.sum(w[:, None] * mel_clean) / (float(np.sum(w)) * N_MELS))
        return mel_clean - c0, {"lambda": 1.0, "alpha": 0.0, "c0": c0, "voiced_weight": float(np.sum(v_core))}

    w = v_core[idx]
    w_sum = float(np.sum(w))
    wn = w / w_sum
    vm = mel_clean[idx]

    best_sc, best_l, best_a = 1e18, 1.0, 0.0
    for trial in vessel_grid(vm, wn, canon_mu, canon_std):
        w_tot = trial.weight
        sc = trial.offset if profile_static else trial.score
        if sc < best_sc:
            best_sc, best_l, best_a = sc, trial.lam, trial.alpha

    warped = warp_mel_spectrum(mel_clean, best_l)
    c0 = float(np.sum(wn[:, None] * warped[idx]) / float(N_MELS))
    out = warped - c0 - best_a * _TILT_BASIS[None, :]

    # Smooth C^inf vocal-cavity bias shrinkage (no hard step at post_dist)
    v_out = out[idx]
    cav = (wn @ (v_out - v_out.mean(axis=1, keepdims=True))) - canon_mu
    post_dist = float(np.mean(w_tot * cav * cav))
    shrink = 0.55 * (w_sum / (w_sum + 30.0)) * (post_dist / (post_dist + 0.06))
    out = out - shrink * cav[None, :]
    return out, {"lambda": best_l, "alpha": best_a, "c0": c0, "voiced_weight": w_sum}


def active_weights(p_sp: np.ndarray | None, T: int) -> tuple[np.ndarray, np.ndarray]:
    """Return both R22 frame weights and their unit-sum form."""
    if p_sp is not None and float(np.sum(p_sp)) >= 4.0:
        w = p_sp
    else:
        w = np.ones(T, dtype=np.float64)
    wn = w / float(np.sum(w))
    return w, wn


def assemble_frame_channels_44(
    mel_canon: np.ndarray,
    log_rms: np.ndarray,
    harm: np.ndarray,
    zcr: np.ndarray,
    flux: np.ndarray,
    burst: np.ndarray,
    p_sp: np.ndarray | None = None,
) -> np.ndarray:
    """Build 44-dim per-frame observation vector using continuous `p_sp`-weighted CMVN."""
    T = mel_canon.shape[0]
    cep = mel_canon @ DCT_MAT.T  # [T, 16]

    w, wn = active_weights(p_sp, T)
    mu = wn @ cep
    sd = np.maximum(np.sqrt(np.maximum(wn @ ((cep - mu[None, :]) ** 2), 0.0)), CMVN_STD_FLOOR)
    cep_cmvn = np.clip((cep - mu[None, :]) / sd[None, :], -SPECTRAL_LIMIT, SPECTRAL_LIMIT)

    # 120 ms slow-background Motion DCT-16
    mel_bg = smooth_120ms_clamped(mel_canon)
    motion_cep = np.clip(((mel_canon - mel_bg) * 0.5) @ DCT_MAT.T, -SPECTRAL_LIMIT, SPECTRAL_LIMIT)

    # Continuous weighted-95th-percentile utterance energy reference
    rms_ref = _weighted_percentile(log_rms, w, 95.0)
    rel_rms = np.clip((log_rms - rms_ref) / 2.5, -4.0, 2.0)
    d_rms = np.zeros(T, dtype=np.float64)
    if T > 2:
        d_rms[1:-1] = np.clip((log_rms[2:] - log_rms[:-2]) * 0.5, -3.0, 3.0)
    zcr4 = zcr * 4.0
    flux_c = np.clip(flux, 0.0, 4.0)
    burst_c = np.clip(burst, 0.0, 4.0)

    # Short-range ±20 ms deltas
    d_rel_rms = np.clip(_delta_1d(rel_rms), -3.0, 3.0)
    d_harm = np.clip(_delta_1d(harm), -2.0, 2.0)
    d_zcr4 = np.clip(_delta_1d(zcr4), -3.0, 3.0)
    d_c0 = np.clip(_delta_1d(cep_cmvn[:, 0]), -3.0, 3.0)
    d_c1 = np.clip(_delta_1d(cep_cmvn[:, 1]), -3.0, 3.0)
    d_c2 = np.clip(_delta_1d(cep_cmvn[:, 2]), -3.0, 3.0)

    out = np.empty((T, C_FRAME), dtype=np.float64)
    out[:, 0:16] = cep_cmvn
    out[:, 16:32] = motion_cep
    out[:, 32] = rel_rms
    out[:, 33] = d_rms
    out[:, 34] = harm
    out[:, 35] = zcr4
    out[:, 36] = flux_c
    out[:, 37] = burst_c
    out[:, 38] = d_rel_rms
    out[:, 39] = d_harm
    out[:, 40] = d_zcr4
    out[:, 41] = d_c0
    out[:, 42] = d_c1
    out[:, 43] = d_c2
    return out


def splice_context_window(feats_44: np.ndarray, offsets: tuple[int, ...] = OFFSETS) -> np.ndarray:
    """Splice 9 frames across ±120 ms with per-utterance edge clamping -> [T, 396]."""
    T, C = feats_44.shape
    out = np.empty((T, C * len(offsets)), dtype=feats_44.dtype)
    idx_base = np.arange(T)
    for oi, off in enumerate(offsets):
        idx = np.clip(idx_base + off, 0, T - 1)
        out[:, oi * C : (oi + 1) * C] = feats_44[idx]
    return out


def splice_indexed_windows(
    all_feats_44: np.ndarray,
    utt_ends: np.ndarray,
    frame_ids: np.ndarray,
    offsets: tuple[int, ...] = OFFSETS,
) -> np.ndarray:
    """Clamped ±120 ms splicing for arbitrary global frame indices (never crosses utterance boundaries)."""
    which = np.searchsorted(utt_ends, frame_ids, side="right")
    first = utt_ends[which - 1]
    last = utt_ends[which] - 1
    parts = [
        all_feats_44[np.maximum(first, np.minimum(last, frame_ids + off))]
        for off in offsets
    ]
    return np.hstack(parts)


def extract_r22_frontend(
    x16: np.ndarray,
    canon_mu: np.ndarray,
    canon_std: np.ndarray,
    *,
    use_vessel: bool = True,
    use_noise: bool = True,
    use_comb: bool = True,
    allow_low_putt: bool = False,
    keep_contrast: bool = False,
    profile_static: bool = False,
) -> dict:
    """R22 front-end. Request keep_contrast for an in-memory log-Mel inverse."""
    raw = extract_raw_frames(x16)
    T = raw["mel"].shape[0]
    field = analyze_continuous_speech_field(
        raw["mel"],
        raw["mel_comb"],
        raw["log_rms"],
        raw["harm"],
        raw["zcr"],
        raw["burst"],
        use_noise=use_noise,
        use_comb=use_comb,
    )
    has_speech = (T >= 4) and (field["p_utt"] >= PUTT_FAST_REJECT)
    if (not has_speech and not allow_low_putt) or T < 4:
        return {
            "has_speech": False,
            "feats_44": np.zeros((T, C_FRAME), dtype=np.float64),
            "p_sp": field["p_sp"],
            "p_utt": float(field["p_utt"]),
            "est_snr_db": float(field["est_snr_db"]),
            "vessel": {"lambda": 1.0, "alpha": 0.0, "c0": 0.0, "voiced_weight": 0.0},
        }

    mel_c, v_params = apply_continuous_vessel_inv(
        field["mel_clean"],
        field["v_core"],
        field["p_sp"],
        canon_mu,
        canon_std,
        enabled=use_vessel,
        profile_static=profile_static,
    )
    feats_44 = assemble_frame_channels_44(
        mel_c,
        raw["log_rms"],
        raw["harm"],
        raw["zcr"],
        raw["flux"],
        raw["burst"],
        p_sp=field["p_sp"],
    )
    result = {
        "has_speech": has_speech,
        "feats_44": feats_44,
        "p_sp": field["p_sp"],
        "p_utt": float(field["p_utt"]),
        "est_snr_db": float(field["est_snr_db"]),
        "vessel": v_params,
    }
    if keep_contrast:
        if __package__:
            from .contrast22 import Contrast
        else:
            from contrast22 import Contrast

        result["contrast"] = Contrast.capture(field["mel_clean"], feats_44, field["p_sp"], v_params["lambda"])
    return result


__all__ = [
    "active_weights",
    "C_FRAME",
    "CMVN_STD_FLOOR",
    "LAMBDA_GRID",
    "MOTION_KERNEL",
    "MOTION_RADIUS",
    "N_CEP",
    "N_MELS",
    "N_OFFSETS",
    "OFFSETS",
    "PUTT_FAST_REJECT",
    "SR",
    "WIN_DIM",
    "analyze_continuous_speech_field",
    "apply_continuous_vessel_inv",
    "assemble_frame_channels_44",
    "extract_r22_frontend",
    "extract_raw_frames",
    "fit_canonical_vowel_template_iter2",
    "read_wav_16k",
    "resample_to_16k",
    "smooth_120ms_clamped",
    "splice_context_window",
    "splice_indexed_windows",
]
