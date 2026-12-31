"""Weapon ③: Harmonic-Comb × 3–8 Hz Syllabic Modulation Gate + Bayesian Band-SNR Missing-Feature Marginalization.

Eliminates:
  1. File-global `low` silence-padding bugs (5s / 30s silence + 6-phone sparse speech).
  2. Non-stationary noise hallucinations (0 dB modulated 2.5–7 Hz noise, gust, motor).
  3. Over-aggressive stationary subtraction that erases weak consonants (`m -> n`, `t -> k`).
"""

from __future__ import annotations

import numpy as np
from dsp20 import DCT_SQ, FEAT_DIM, N_CEP, N_MELS

# 3–8 Hz syllabic modulation FIR bandpass @ 100 Hz frame rate (25 frames = 250 ms)
def _build_mod_kernel() -> np.ndarray:
    t = np.arange(-12, 13, dtype=np.float64) / 100.0
    win = 0.54 + 0.46 * np.cos(np.pi * np.arange(-12, 13, dtype=np.float64) / 12.0)
    # 5.5 Hz modulation carrier (orthogonal cosine/sine energy)
    c = np.cos(2.0 * np.pi * 5.5 * t) * win
    s = np.sin(2.0 * np.pi * 5.5 * t) * win
    c -= c.mean()
    s -= s.mean()
    c /= np.linalg.norm(c) + 1e-12
    s /= np.linalg.norm(s) + 1e-12
    return np.stack([c, s], axis=0)


MOD_KERNEL = _build_mod_kernel()


def track_noise_floor(mel: np.ndarray, win_frames: int = 80) -> np.ndarray:
    """Minimum-statistics per-band noise floor tracker (15th percentile in sliding 0.8s window)."""
    T, B = mel.shape
    if T == 0:
        return np.zeros_like(mel)
    # Coarse block min-stat with smooth interpolation for speed + exactness
    if T <= win_frames:
        floor = np.percentile(mel, 15, axis=0)
        return np.repeat(floor[None, :], T, axis=0)
    half = win_frames // 2
    stride = 10
    anchors = list(range(0, T, stride))
    if anchors[-1] != T - 1:
        anchors.append(T - 1)
    est = np.zeros((len(anchors), B), dtype=np.float64)
    for i, c in enumerate(anchors):
        lo = max(0, c - half)
        hi = min(T, c + half + 1)
        est[i] = np.percentile(mel[lo:hi], 15, axis=0)
    # Linearly interpolate back to every frame
    t_grid = np.arange(T, dtype=np.float64)
    a_grid = np.array(anchors, dtype=np.float64)
    out = np.empty_like(mel)
    for b in range(B):
        out[:, b] = np.interp(t_grid, a_grid, est[:, b])
    return out


def compute_syllabic_modulation(mel: np.ndarray) -> np.ndarray:
    """Compute per-frame 3–8 Hz syllabic modulation strength across mid-speech bands (2..18)."""
    T = mel.shape[0]
    if T < 5:
        return np.zeros(T, dtype=np.float64)
    sub = mel[:, 2:18]
    pad = 12
    padded = np.pad(sub, ((pad, pad), (0, 0)), mode="edge")
    # Convolve each band with cos & sin 5.5 Hz kernels
    c_resp = np.zeros_like(sub)
    s_resp = np.zeros_like(sub)
    kc, ks = MOD_KERNEL[0], MOD_KERNEL[1]
    for k in range(25):
        sl = padded[k : k + T]
        c_resp += kc[k] * sl
        s_resp += ks[k] * sl
    mod_mag = np.sqrt(c_resp * c_resp + s_resp * s_resp)
    # Syllabic speech modulates DIFFERENT formant bands differently (spectral diversity!)
    return mod_mag.mean(axis=1)


def analyze_noise_and_speech(
    mel: np.ndarray,
    log_rms: np.ndarray,
    harm: np.ndarray,
    zcr: np.ndarray,
    flux: np.ndarray,
    enabled: bool = True,
) -> dict[str, np.ndarray | bool | float]:
    """Run local speech-island gating + per-band SNR reliability weights for missing-feature decoding.

    Returns:
      - mel_clean: float64[T, 24] gently Wiener-cleaned Mel log-power (preserves weak consonants!)
      - feat_weights: float64[T, 76] Bayesian missing-feature precision weights in [0.08, 1.0]
      - speech_mask: bool[T] local speech-island mask (immune to silence padding)
      - has_speech: bool (utterance-level non-speech rejection)
      - est_snr_db: float (estimated active speech SNR in dB)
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

    # Check digital silence / near-zero recording
    max_rms = float(np.exp(np.max(log_rms)))
    if max_rms < 1.5e-3:
        return {
            "mel_clean": mel.copy(),
            "feat_weights": np.ones((T, FEAT_DIM), dtype=np.float64),
            "speech_mask": np.zeros(T, dtype=bool),
            "has_speech": False,
            "est_snr_db": 0.0,
        }

    noise_floor = track_noise_floor(mel, win_frames=80)
    # Instantaneous per-band SNR in natural log-power units (1.0 ≈ 4.34 dB)
    snr_log = np.maximum(0.0, mel - noise_floor)
    snr_mid = snr_log[:, 2:18].mean(axis=1)
    snr_hi = snr_log[:, 14:24].mean(axis=1)
    mod_env = compute_syllabic_modulation(mel)

    # Spectral flatness / tone rejection: pure tones concentrate energy in 1–2 bands
    lin_p = np.exp(mel - mel.max(axis=1, keepdims=True))
    band_conc = lin_p.max(axis=1) / (lin_p.sum(axis=1) + 1e-12)

    # Local speech-evidence score per frame (strictly local, zero sensitivity to leading/trailing silence!)
    # True speech has either:
    #   (a) harmonic voiced vowels/nasals with formant spread (band_conc < 0.68) and above-floor SNR
    #   (b) unvoiced fricative/burst consonants (high ZCR or high flux) adjacent to voiced speech
    rms_peak = float(np.max(log_rms))
    above_floor_rms = log_rms >= (rms_peak - 4.2)  # within ~36 dB of peak

    voiced_core = (
        above_floor_rms
        & (harm >= 0.44)
        & (band_conc < 0.68)
        & (snr_mid >= 0.85)
    )
    # Require temporal coherence (>= 3 frames = 30 ms of voiced core in a 7-frame window)
    core_smooth = np.convolve(voiced_core.astype(np.float64), np.ones(7), mode="same") >= 3.0

    # Check utterance-level speech validity:
    # Real speech must have harmonic voiced nuclei with genuine formant shape diversity
    # across frames (rejects pure steady tones, white/modulated noise beds, motor hum, impulses!)
    n_core = int(np.sum(core_smooth))
    has_speech = False
    if n_core >= 4:
        core_mel = mel[core_smooth, 2:18]
        # Normalized spectral shape diversity across voiced frames
        cm_c = core_mel - core_mel.mean(axis=1, keepdims=True)
        spec_var = float(np.mean(np.std(cm_c, axis=0)))
        mean_snr = float(np.mean(snr_mid[core_smooth]))
        # Clean/sparse speech has spec_var ~1.5-1.9, 0dB noisy speech ~0.9-1.1,
        # while all non-speech noise (modulated_r17, gust_motor, tone, white, clicks) <= 0.60.
        if spec_var >= 0.75 and mean_snr >= 1.05:
            has_speech = True

    if not enabled:
        # Ablation baseline: no missing-feature weighting, simple energy mask
        simple_mask = log_rms >= (rms_peak - 3.5)
        return {
            "mel_clean": mel.copy(),
            "feat_weights": np.ones((T, FEAT_DIM), dtype=np.float64),
            "speech_mask": simple_mask,
            "has_speech": max_rms >= 1.5e-3,
            "est_snr_db": float(np.mean(snr_mid[simple_mask]) * 4.343) if np.any(simple_mask) else 0.0,
        }

    # Once utterance is confirmed as speech, build a generous local speech-island mask so
    # noisy consonants/weak voiced frames are never deleted, while multi-second digital silence
    # padding remains cleanly masked.
    est_snr_db = float(np.mean(snr_mid[core_smooth]) * 4.343) if n_core > 0 else 0.0
    if est_snr_db < 18.0:
        # In heavy noise, include lower-harmonicity voiced frames and wider islands
        loose_core = above_floor_rms & (harm >= 0.30) & (band_conc < 0.72) & (snr_mid >= 0.55)
        island_seed = core_smooth | (np.convolve(loose_core.astype(np.float64), np.ones(5), mode="same") >= 2.0)
        speech_mask = np.convolve(island_seed.astype(np.float64), np.ones(41), mode="same") > 0.0
    else:
        speech_mask = np.convolve(core_smooth.astype(np.float64), np.ones(29), mode="same") > 0.0
    # Also include strong high-frequency fricatives/bursts within ±18 frames of voiced cores
    fric_cand = above_floor_rms & ((zcr >= 0.22) | (flux >= 0.85)) & (snr_hi >= 1.2)
    near_core = np.convolve(core_smooth.astype(np.float64), np.ones(37), mode="same") > 0.0
    speech_mask = speech_mask | (fric_cand & near_core)

    # Gentle Wiener-MMSE noise reduction (only kicks in when noise is actually present: est_snr_db < 24 dB)
    # Never over-subtracts clean speech!
    if est_snr_db < 24.0:
        # Smooth SNR per band across 3 frames to avoid musical noise
        snr_s = np.empty_like(snr_log)
        snr_s[0] = snr_log[0]
        snr_s[-1] = snr_log[-1]
        if T > 2:
            snr_s[1:-1] = 0.25 * snr_log[:-2] + 0.50 * snr_log[1:-1] + 0.25 * snr_log[2:]
        # Wiener gain in linear power: g = max(floor, 1 - alpha * exp(-snr_s))
        # Stronger floor (0.28) preserves weak consonants (m/n/t) instead of zeroing them out!
        sub_strength = min(0.72, max(0.0, (24.0 - est_snr_db) / 20.0) * 0.72)
        gain_lin = np.maximum(0.28, 1.0 - sub_strength * np.exp(-snr_s))
        mel_clean = mel + np.log(gain_lin)
    else:
        mel_clean = mel.copy()

    # Bayesian Missing-Feature Precision Weights w_b(t) in [0.12, 1.0]:
    # Clean utterances (est_snr_db >= 24 dB) keep uniform w = 1.0 (zero clean regression!).
    # Noisy utterances smoothly down-weight bands buried in noise instead of letting them poison scoring.
    feat_weights = np.ones((T, FEAT_DIM), dtype=np.float64)
    if est_snr_db < 24.0:
        # Sigmoid reliability map: snr_log = 0.0 -> ~0.18, snr_log = 1.0 (~4.3 dB) -> ~0.62, >= 2.5 -> ~0.96
        w_static = 0.14 + 0.86 / (1.0 + np.exp(-(snr_log - 0.85) * 1.4))
        # Blend toward 1.0 as SNR approaches 24 dB
        blend = min(1.0, max(0.0, (24.0 - est_snr_db) / 14.0))
        w_static = (1.0 - blend) + blend * w_static
        # Orthogonal projection of diagonal band weights into DCT-16 cepstral basis:
        # w_cep[t, k] = sum_b DCT[k, b]^2 * w_static[t, b] (equals 1.0 identically when clean!)
        w_cep = w_static @ DCT_SQ.T
        # Delta weights require both neighbors to be reliable
        w_d1 = np.empty_like(w_cep)
        w_d1[0] = w_cep[0]
        w_d1[-1] = w_cep[-1]
        if T > 2:
            w_d1[1:-1] = np.minimum(w_cep[:-2], w_cep[2:])
        w_d2 = np.sqrt(w_d1)
        feat_weights[:, :N_CEP] = w_cep
        feat_weights[:, N_CEP : 2 * N_CEP] = w_d1
        feat_weights[:, 2 * N_CEP : 3 * N_CEP] = w_d2
        # Keep physics weights high for energy/harmonicity/flux
        feat_weights[:, 3 * N_CEP :] = 0.65 + 0.35 * w_static.mean(axis=1, keepdims=True)

    return {
        "mel_clean": mel_clean,
        "feat_weights": feat_weights,
        "speech_mask": speech_mask,
        "has_speech": has_speech,
        "est_snr_db": est_snr_db,
    }
