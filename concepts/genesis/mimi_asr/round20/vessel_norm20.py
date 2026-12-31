"""Weapon ②: Blind VesselOp⁻¹ Lie-Group Vocal-Tract & Glottal-Tilt Canonicalization.

Estimates vocal-tract length scale (lambda), glottal spectral tilt (alpha), DC gauge (c0),
and damped channel cavity offset directly from voiced vowel nuclei of an unseen utterance
in closed form (zero speaker ID, zero adaptation text, zero neural weights).
"""

from __future__ import annotations

import numpy as np
from dsp20 import MEL_CENTER_HZ, N_MELS

# Centered log-frequency basis for glottal spectral tilt (alpha)
_LOG_F = np.log(MEL_CENTER_HZ / 1000.0)
_TILT_BASIS = _LOG_F - _LOG_F.mean()
_TILT_NORM2 = float(np.dot(_TILT_BASIS, _TILT_BASIS))
_MEL_GRID = np.arange(N_MELS, dtype=np.float64)

# Candidate vocal-tract warp factors lambda in [0.80, 1.24]
LAMBDA_GRID = np.linspace(0.80, 1.24, 23)


def warp_mel_spectrum(mel: np.ndarray, lam: float) -> np.ndarray:
    """Warp 24-band Mel log-power along physical frequency axis by factor `lam` (f' = f * lam).

    lam > 1.0 shifts a shorter vocal tract (higher formants, e.g. high-pitched speaker)
    downward onto the canonical vocal tract; lam < 1.0 shifts a longer vocal tract upward.
    """
    if abs(lam - 1.0) < 1e-6:
        return mel.copy()
    # Map target canonical center frequency f_c -> source frequency f_c * lam
    src_hz = MEL_CENTER_HZ * lam
    src_pos = np.interp(src_hz, MEL_CENTER_HZ, _MEL_GRID)
    lo = np.floor(src_pos).astype(np.int64)
    hi = np.minimum(N_MELS - 1, lo + 1)
    frac = src_pos - lo
    return mel[:, lo] * (1.0 - frac) + mel[:, hi] * frac


def fit_canonical_vowel_template(
    voiced_mel_frames: np.ndarray,
) -> dict[str, np.ndarray]:
    """Fit canonical voiced-vowel spectral manifold (mean, std) from training utterances."""
    if voiced_mel_frames.shape[0] < 10:
        raise ValueError("insufficient voiced frames to fit canonical VesselOp template")
    # Remove per-frame mean (DC level) so template represents pure vocal-tract + glottal shape
    centered = voiced_mel_frames - voiced_mel_frames.mean(axis=1, keepdims=True)
    mu = centered.mean(axis=0)
    std = np.maximum(0.35, centered.std(axis=0))
    return {"canon_mu": mu, "canon_std": std}


def estimate_and_apply_vessel_inv(
    mel: np.ndarray,
    log_rms: np.ndarray,
    harm: np.ndarray,
    canon_mu: np.ndarray,
    canon_std: np.ndarray,
    speech_mask: np.ndarray | None = None,
    enabled: bool = True,
) -> tuple[np.ndarray, dict[str, float]]:
    """Blindly estimate speaker VesselOp (lambda, alpha, c0, cavity) and apply VesselOp⁻¹.

    Returns (canonicalized_mel[T, 24], params_dict).
    """
    T = mel.shape[0]
    if T == 0:
        return mel.copy(), {"lambda": 1.0, "alpha": 0.0, "c0": 0.0, "voiced_frames": 0}

    # Select high-harmonicity voiced vowel nuclei inside active speech
    active = speech_mask if (speech_mask is not None and np.any(speech_mask)) else np.ones(T, dtype=bool)
    rms_thr = float(np.percentile(log_rms[active], 40))
    voiced = active & (harm >= 0.45) & (log_rms >= rms_thr)
    n_voiced = int(np.sum(voiced))

    if not enabled or n_voiced < 6:
        # Fallback: simple utterance mean-level normalization only (no warp/tilt)
        ref = mel[active] if np.any(active) else mel
        c0 = float(ref.mean())
        return mel - c0, {"lambda": 1.0, "alpha": 0.0, "c0": c0, "voiced_frames": n_voiced}

    v_mel = mel[voiced]
    inv_var = 1.0 / (canon_std * canon_std)
    # Weight formant-critical mid bands (250 Hz .. 4500 Hz, bands 2..19) highest for VTLN
    band_w = np.ones(N_MELS, dtype=np.float64)
    band_w[:2] = 0.35
    band_w[20:] = 0.45
    w_tot = band_w * inv_var

    best_score = float("inf")
    best_lam = 1.0
    best_alpha = 0.0

    for lam in LAMBDA_GRID:
        w_v = warp_mel_spectrum(v_mel, float(lam))
        w_vc = w_v - w_v.mean(axis=1, keepdims=True)
        mu_u = w_vc.mean(axis=0)
        std_u = np.maximum(0.25, w_vc.std(axis=0))

        # Closed-form glottal tilt difference alpha between utterance and canonical manifold
        diff_raw = mu_u - canon_mu
        alpha = float(np.dot(diff_raw, _TILT_BASIS) / _TILT_NORM2)
        alpha = max(-2.2, min(2.2, alpha))
        diff_aligned = diff_raw - alpha * _TILT_BASIS
        diff_aligned -= diff_aligned.mean()

        # Match both vowel centroid AND dispersion (captures formant-space stretch!)
        mean_cost = float(np.sum(w_tot * diff_aligned * diff_aligned)) / float(N_MELS)
        var_cost = float(np.sum(band_w * (np.log(std_u / canon_std) ** 2))) / float(N_MELS)
        prior = 0.45 * ((float(lam) - 1.0) ** 2)
        score = mean_cost + 0.50 * var_cost + prior
        if score < best_score:
            best_score = score
            best_lam = float(lam)
            best_alpha = alpha

    # Apply VesselOp⁻¹: (1) VTLN warp, (2) DC gauge removal, (3) glottal tilt removal,
    # (4) damped channel/cavity bias centering (0.45 damping protects short utterances from vowel-set bias)
    warped = warp_mel_spectrum(mel, best_lam)
    v_warped = warped[voiced]
    c0 = float(v_warped.mean())
    warped = warped - c0
    warped = warped - best_alpha * _TILT_BASIS[None, :]

    # Damped residual cavity offset (shrinks toward 0 when utterance has few voiced frames)
    v_post = warped[voiced]
    v_post_c = v_post - v_post.mean(axis=1, keepdims=True)
    cavity_delta = v_post_c.mean(axis=0) - canon_mu
    shrink = min(0.55, 0.55 * (n_voiced / (n_voiced + 30.0)))
    warped = warped - shrink * cavity_delta[None, :]

    return warped, {
        "lambda": best_lam,
        "alpha": best_alpha,
        "c0": c0,
        "voiced_frames": n_voiced,
    }
