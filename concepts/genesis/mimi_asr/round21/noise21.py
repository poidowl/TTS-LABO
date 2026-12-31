"""Wall ③: FS01 Periodic/Aperiodic Dual-Stream Denoiser + Formant-Diversity Gate + Missing-Feature Weights.

Upgrades over R20 (`noise20.py`):
  1. Periodic stream (voiced frames, harm >= 0.32) blends in F0 Harmonic-Comb Mel (`mel_comb`) under
     noisy conditions (est_snr_db < 22 dB), rejecting inter-harmonic & out-of-comb noise without touching clean speech.
  2. Aperiodic stream (unvoiced stops/fricatives) protects high-frequency transient bursts (`burst >= 0.45`)
     using a fast 150 ms local noise floor and elevated high-band Wiener gain floor (>= 0.50).
  3. Retains 0/30 formant-diversity non-speech rejection (`spec_var >= 0.75`) and orthogonal DCT-16
     missing-feature precision weights `diag(DCT · diag(w) · DCT^T)`.
"""

from __future__ import annotations

import numpy as np
from dsp21 import DCT_SQ, FEAT_DIM, N_CEP, N_MELS


def track_noise_floor(mel: np.ndarray, win_frames: int = 80, stride: int = 10, pct: float = 15.0) -> np.ndarray:
    """Minimum-statistics per-band noise floor tracker (percentile in sliding window)."""
    T, B = mel.shape
    if T == 0:
        return np.zeros_like(mel)
    if T <= win_frames:
        floor = np.percentile(mel, pct, axis=0)
        return np.repeat(floor[None, :], T, axis=0)
    half = win_frames // 2
    anchors = list(range(0, T, stride))
    if anchors[-1] != T - 1:
        anchors.append(T - 1)
    est = np.zeros((len(anchors), B), dtype=np.float64)
    for i, c in enumerate(anchors):
        lo = max(0, c - half)
        hi = min(T, c + half + 1)
        est[i] = np.percentile(mel[lo:hi], pct, axis=0)
    t_grid = np.arange(T, dtype=np.float64)
    a_grid = np.array(anchors, dtype=np.float64)
    out = np.empty_like(mel)
    for b in range(B):
        out[:, b] = np.interp(t_grid, a_grid, est[:, b])
    return out


def analyze_noise_and_speech(
    mel: np.ndarray,
    mel_comb: np.ndarray,
    log_rms: np.ndarray,
    harm: np.ndarray,
    zcr: np.ndarray,
    flux: np.ndarray,
    burst: np.ndarray,
    enabled: bool = True,
    use_comb: bool = True,
) -> dict[str, np.ndarray | bool | float]:
    """Run FS01 dual-stream speech gating, comb-assisted Wiener cleaning, and missing-feature weights.

    Returns:
      - mel_clean: float64[T, 24]
      - feat_weights: float64[T, 54] Bayesian missing-feature precision weights in [0.14, 1.0]
      - speech_mask: bool[T]
      - has_speech: bool
      - est_snr_db: float
    """
    T = mel.shape[0]
    if T == 0:
        return {
            "mel_clean": mel.copy(),
            "feat_weights": np.ones((0, FEAT_DIM), dtype=np.float64),
            "speech_mask": np.zeros(0, dtype=bool),
            "has_speech": False,
            "est_snr_db": 0.0,
        }

    max_rms = float(np.exp(np.max(log_rms)))
    if max_rms < 1.5e-3:
        return {
            "mel_clean": mel.copy(),
            "feat_weights": np.ones((T, FEAT_DIM), dtype=np.float64),
            "speech_mask": np.zeros(T, dtype=bool),
            "has_speech": False,
            "est_snr_db": 0.0,
        }

    noise_floor = track_noise_floor(mel, win_frames=80, stride=10, pct=15.0)
    snr_log = np.maximum(0.0, mel - noise_floor)
    snr_mid = snr_log[:, 2:18].mean(axis=1)
    snr_hi = snr_log[:, 14:24].mean(axis=1)

    lin_p = np.exp(mel - mel.max(axis=1, keepdims=True))
    band_conc = lin_p.max(axis=1) / (lin_p.sum(axis=1) + 1e-12)

    rms_peak = float(np.max(log_rms))
    above_floor_rms = log_rms >= (rms_peak - 4.2)

    voiced_core = (
        above_floor_rms
        & (harm >= 0.44)
        & (band_conc < 0.68)
        & (snr_mid >= 0.85)
    )
    core_smooth = np.convolve(voiced_core.astype(np.float64), np.ones(7), mode="same") >= 3.0

    # Formant-shape diversity non-speech rejection (0/30 triggers on all 5 noise families)
    n_core = int(np.sum(core_smooth))
    has_speech = False
    if n_core >= 4:
        core_mel = mel[core_smooth, 2:18]
        cm_c = core_mel - core_mel.mean(axis=1, keepdims=True)
        spec_var = float(np.mean(np.std(cm_c, axis=0)))
        mean_snr = float(np.mean(snr_mid[core_smooth]))
        if spec_var >= 0.75 and mean_snr >= 1.05:
            has_speech = True

    if not enabled:
        simple_mask = log_rms >= (rms_peak - 3.5)
        return {
            "mel_clean": mel.copy(),
            "feat_weights": np.ones((T, FEAT_DIM), dtype=np.float64),
            "speech_mask": simple_mask,
            "has_speech": max_rms >= 1.5e-3,
            "est_snr_db": float(np.mean(snr_mid[simple_mask]) * 4.343) if np.any(simple_mask) else 0.0,
        }

    est_snr_db = float(np.mean(snr_mid[core_smooth]) * 4.343) if n_core > 0 else 0.0
    if est_snr_db < 18.0:
        loose_core = above_floor_rms & (harm >= 0.30) & (band_conc < 0.72) & (snr_mid >= 0.55)
        island_seed = core_smooth | (np.convolve(loose_core.astype(np.float64), np.ones(5), mode="same") >= 2.0)
        speech_mask = np.convolve(island_seed.astype(np.float64), np.ones(41), mode="same") > 0.0
    else:
        speech_mask = np.convolve(core_smooth.astype(np.float64), np.ones(29), mode="same") > 0.0
    # Aperiodic consonant rescue: high-frequency bursts/fricatives within ±18 frames of voiced cores
    fric_cand = above_floor_rms & ((zcr >= 0.22) | (flux >= 0.85) | (burst >= 0.55)) & (snr_hi >= 1.0)
    near_core = np.convolve(core_smooth.astype(np.float64), np.ones(37), mode="same") > 0.0
    speech_mask = speech_mask | (fric_cand & near_core)

    # FS01 Dual-Stream Denoising (activates strictly below 24 dB -> zero clean distortion!)
    if est_snr_db < 24.0:
        noise_blend = min(1.0, max(0.0, (24.0 - est_snr_db) / 14.0))
        # (A) Periodic stream: blend F0 harmonic-comb spectrum on voiced frames
        if use_comb:
            comb_w = noise_blend * 0.65 * np.clip((harm - 0.32) / 0.35, 0.0, 1.0)
            mel_base = (1.0 - comb_w[:, None]) * mel + comb_w[:, None] * mel_comb
        else:
            mel_base = mel.copy()

        # (B) Fast 150 ms local noise floor for high-band aperiodic transient SNR
        fast_floor_hi = track_noise_floor(mel_base[:, 12:], win_frames=15, stride=5, pct=20.0)
        snr_eff = snr_log.copy()
        snr_eff[:, 12:] = np.maximum(snr_log[:, 12:], np.maximum(0.0, mel_base[:, 12:] - fast_floor_hi))

        snr_s = np.empty_like(snr_eff)
        snr_s[0] = snr_eff[0]
        snr_s[-1] = snr_eff[-1]
        if T > 2:
            snr_s[1:-1] = 0.25 * snr_eff[:-2] + 0.50 * snr_eff[1:-1] + 0.25 * snr_eff[2:]

        sub_strength = min(0.72, max(0.0, (24.0 - est_snr_db) / 20.0) * 0.72)
        gain_lin = np.maximum(0.28, 1.0 - sub_strength * np.exp(-snr_s))
        # Protect unvoiced stop/fricative bursts on high bands (12..23)
        burst_guard = (burst >= 0.45) & (harm < 0.40)
        if np.any(burst_guard):
            gain_lin[burst_guard, 12:] = np.maximum(gain_lin[burst_guard, 12:], 0.55)
        mel_clean = mel_base + np.log(gain_lin)
    else:
        mel_clean = mel.copy()
        snr_eff = snr_log

    # Orthogonal DCT-16 Bayesian Missing-Feature Precision Weights
    feat_weights = np.ones((T, FEAT_DIM), dtype=np.float64)
    if est_snr_db < 24.0:
        w_static = 0.14 + 0.86 / (1.0 + np.exp(-(snr_eff - 0.85) * 1.4))
        blend = min(1.0, max(0.0, (24.0 - est_snr_db) / 14.0))
        w_static = (1.0 - blend) + blend * w_static
        w_cep = w_static @ DCT_SQ.T
        w_d1 = np.empty_like(w_cep)
        w_d1[0] = w_cep[0]
        w_d1[-1] = w_cep[-1]
        if T > 2:
            w_d1[1:-1] = np.minimum(w_cep[:-2], w_cep[2:])
        w_d2 = np.sqrt(w_d1)
        feat_weights[:, :N_CEP] = w_cep
        feat_weights[:, N_CEP : 2 * N_CEP] = w_d1
        feat_weights[:, 2 * N_CEP : 3 * N_CEP] = w_d2
        feat_weights[:, 3 * N_CEP :] = 0.65 + 0.35 * w_static.mean(axis=1, keepdims=True)

    return {
        "mel_clean": mel_clean,
        "feat_weights": feat_weights,
        "speech_mask": speech_mask,
        "has_speech": has_speech,
        "est_snr_db": est_snr_db,
    }
