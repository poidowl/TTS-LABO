"""Trackable pure-DSP acoustic measurements on a 10 ms grid.

Supports mono PCM16 RIFF WAV at 16, 24, and 48 kHz (and any 100 Hz multiple >= 16 kHz).
Remainder samples shorter than one 10 ms hop are recorded and never padded into speech.
"""

from __future__ import annotations

import hashlib
from math import gcd
from pathlib import Path
import wave
import numpy as np
from scipy.signal import resample_poly

from . import ANALYSIS_HOP, ANALYSIS_SR, HOP_MS

N_ERB = 24
N_FFT = 512
WIN_SAMPLES = 400  # 25 ms @ 16 kHz
AC_WIN_SAMPLES = 480  # 30 ms @ 16 kHz
F0_MIN_HZ = 75.0
F0_MAX_HZ = 640.0

ONSET_BANDS_HZ = (
    (80.0, 400.0),
    (400.0, 1000.0),
    (1000.0, 2400.0),
    (2400.0, 4000.0),
    (4000.0, 6000.0),
    (6000.0, 7800.0),
)


def _hz_to_erb(hz: np.ndarray | float) -> np.ndarray | float:
    return 21.4 * np.log10(1.0 + np.asarray(hz) / 229.0)


def _erb_to_hz(erb: np.ndarray | float) -> np.ndarray | float:
    return 229.0 * (10.0 ** (np.asarray(erb) / 21.4) - 1.0)


def _build_erb_filterbank(n_erb: int = N_ERB, n_fft: int = N_FFT, sr: int = ANALYSIS_SR):
    freqs = np.fft.rfftfreq(n_fft, 1.0 / sr)
    erb_edges = np.linspace(_hz_to_erb(90.0), _hz_to_erb(7650.0), n_erb + 2)
    hz_pts = _erb_to_hz(erb_edges)
    fb = np.zeros((n_erb, len(freqs)), dtype=np.float64)
    for b in range(n_erb):
        lo, mid, hi = hz_pts[b], hz_pts[b + 1], hz_pts[b + 2]
        up = (freqs - lo) / max(1e-9, mid - lo)
        dn = (hi - freqs) / max(1e-9, hi - mid)
        w = np.maximum(0.0, np.minimum(up, dn))
        s = w.sum()
        if s > 0:
            fb[b] = w / s
    return fb, hz_pts[1:-1]


ERB_FB, ERB_CENTERS_HZ = _build_erb_filterbank()
FFT_FREQS = np.fft.rfftfreq(N_FFT, 1.0 / ANALYSIS_SR)
HANN_25MS = np.hanning(WIN_SAMPLES)
HANN_25MS_NORM = float(np.sum(HANN_25MS**2))

# Cepstral liftering mask: removes F0 harmonic comb ripple (> ~75 Hz -> quefrency >= 25 samples)
# while preserving vocal-tract formants (low quefrencies <= 18 samples = 1.125 ms).
CEPSTRUM_MASK = np.zeros(N_FFT // 2 + 1, dtype=np.float64)
CEPSTRUM_MASK[:15] = 1.0
for _q in range(15, 22):
    CEPSTRUM_MASK[_q] = 0.5 * (1.0 + np.cos(np.pi * (_q - 14) / 8.0))


def file_sha256(path: Path | str) -> str:
    h = hashlib.sha256()
    with Path(path).open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 18), b""):
            h.update(chunk)
    return h.hexdigest()


def audio_leakage_signature(samples: np.ndarray, sr: int) -> dict:
    """Gain- and excerpt-invariant 10 ms RMS envelope signatures for split leakage detection."""
    if len(samples) == 0:
        return {"whole_env": None, "windows": []}
    g = gcd(sr, ANALYSIS_SR)
    x = (
        samples.astype(np.float64)
        if sr == ANALYSIS_SR
        else resample_poly(samples.astype(np.float64), ANALYSIS_SR // g, sr // g)
    )
    x = x - np.mean(x)
    n_frames = len(x) // ANALYSIS_HOP
    if n_frames < 4:
        return {"whole_env": None, "windows": []}
    r = np.sqrt(np.mean(x[: n_frames * ANALYSIS_HOP].reshape(n_frames, ANALYSIS_HOP) ** 2, axis=1))
    r_max = float(np.max(r))
    if r_max < 1e-6:
        return {"whole_env": None, "windows": []}

    r_norm = r / max(1e-12, float(np.mean(r)))
    whole_env = [
        round(float(v), 4)
        for v in np.interp(np.linspace(0, len(r) - 1, 24), np.arange(len(r)), r_norm)
    ]

    windows = []
    w_len = 25  # 250 ms
    for i in range(0, len(r) - w_len + 1, 5):
        w = r[i : i + w_len]
        w_mean = float(np.mean(w))
        w_std = float(np.std(w))
        if w_mean >= 0.15 * r_max and w_std > 0.05 * w_mean:
            wz = (w - w_mean) / w_std
            vec = wz[:24].reshape(12, 2).mean(axis=1)
            windows.append([round(float(v), 3) for v in vec])

    return {"whole_env": whole_env, "windows": windows}


def count_clipped_pcm16(pcm: np.ndarray) -> int:
    """Count both rails without overflowing abs(int16(-32768))."""
    return int(np.count_nonzero((pcm <= -32760) | (pcm >= 32760)))


def read_wav_pcm16(
    path: Path | str,
    start_sample: int = 0,
    end_sample: int | None = None,
) -> dict:
    """Read mono PCM16 WAV without padding tail remainders into extra frames."""
    p = Path(path)
    with wave.open(str(p), "rb") as w:
        channels = w.getnchannels()
        sampwidth = w.getsampwidth()
        sr = w.getframerate()
        total_samples = w.getnframes()
        comp = w.getcomptype()
        if channels != 1 or sampwidth != 2 or comp != "NONE":
            raise ValueError(f"Expected uncompressed mono PCM16 WAV, got ch={channels} width={sampwidth}")
        if sr < 16000 or sr % 100 != 0:
            raise ValueError(f"Expected sample rate >= 16000 Hz divisible by 100, got {sr}")
        raw = w.readframes(total_samples)
        if len(raw) != total_samples * sampwidth:
            raise ValueError(f"Truncated WAV: expected {total_samples * sampwidth} PCM bytes, got {len(raw)}")

    pcm_i16 = np.frombuffer(raw, dtype="<i2")
    stop = total_samples if end_sample is None else int(end_sample)
    start = int(start_sample)
    if not (0 <= start < stop <= total_samples):
        raise ValueError(f"Invalid sample slice [{start}, {stop}) for WAV length {total_samples}")

    hop_samples = sr // (1000 // HOP_MS)
    span_samples = stop - start
    full_frames = span_samples // hop_samples
    remainder_samples = span_samples % hop_samples
    if full_frames < 1:
        raise ValueError("Audio slice shorter than one 10 ms frame")

    usable_end = start + full_frames * hop_samples
    excerpt_i16 = pcm_i16[start:usable_end]
    samples = excerpt_i16.astype(np.float64) / 32768.0
    clipped_samples = count_clipped_pcm16(excerpt_i16)

    return dict(
        samples=samples,
        sr=sr,
        hop_samples=hop_samples,
        total_wav_samples=total_samples,
        origin_sample=start,
        requested_end_sample=stop,
        analyzed_end_sample=usable_end,
        remainder_samples=remainder_samples,
        full_frames=full_frames,
        clipped_samples=clipped_samples,
        rounding_rule="floor_to_whole_10ms_hop_no_padding",
        wav_sha256=file_sha256(p),
        leakage_signature=audio_leakage_signature(samples, sr),
    )


def _regression_delta(arr: np.ndarray) -> np.ndarray:
    """5-frame (+/-20 ms) linear regression slope with clamped boundaries."""
    n = len(arr)
    idx = np.arange(n)
    p1 = arr[np.minimum(n - 1, idx + 1)]
    m1 = arr[np.maximum(0, idx - 1)]
    p2 = arr[np.minimum(n - 1, idx + 2)]
    m2 = arr[np.maximum(0, idx - 2)]
    return (2.0 * (p2 - m2) + (p1 - m1)) / 10.0


def _frame_windows(x16: np.ndarray, n_frames: int, win_len: int) -> np.ndarray:
    """Extract centered windows at (i + 0.5) * 160 samples using edge reflection within clip."""
    half = win_len // 2
    padded = np.pad(x16, (half, half), mode="edge")
    centers = half + (np.arange(n_frames) * ANALYSIS_HOP + ANALYSIS_HOP // 2)
    offsets = np.arange(-half, win_len - half)
    return padded[centers[:, None] + offsets[None, :]]


def _autocorr_periodicity(x16: np.ndarray, n_frames: int, db: np.ndarray):
    """Normalized autocorrelation periodicity in [0, 1] and optional F0 (NaN when unvoiced)."""
    frames = _frame_windows(x16, n_frames, AC_WIN_SAMPLES)
    frames = frames - frames.mean(axis=1, keepdims=True)
    # FFT-based exact linear autocorrelation per frame
    n_ac_fft = 1024
    spec = np.fft.rfft(frames, n=n_ac_fft, axis=1)
    ac = np.fft.irfft(spec * np.conj(spec), n=n_ac_fft, axis=1)[:, : AC_WIN_SAMPLES]
    lag_min = int(np.floor(ANALYSIS_SR / F0_MAX_HZ))  # 25
    lag_max = int(np.ceil(ANALYSIS_SR / F0_MIN_HZ))   # 214
    e0 = ac[:, 0]

    ac_peak = np.zeros(n_frames, dtype=np.float64)
    f0_hz = np.full(n_frames, np.nan, dtype=np.float64)

    # Energy-corrected normalized autocorrelation r(tau)
    csum = np.concatenate([np.zeros((n_frames, 1)), np.cumsum(frames**2, axis=1)], axis=1)
    lags = np.arange(lag_min, lag_max + 1)
    e_left = csum[:, AC_WIN_SAMPLES - lags]
    e_right = csum[:, AC_WIN_SAMPLES : AC_WIN_SAMPLES + 1] - csum[:, lags]
    denom = np.sqrt(np.maximum(1e-18, e_left * e_right))
    norm_ac = np.where(e0[:, None] > 1e-11, ac[:, lags] / denom, 0.0)
    norm_ac = np.clip(norm_ac, -1.0, 1.0)

    # Pick local maxima so monotonic drift at lag_min is not mistaken for pitch
    if norm_ac.shape[1] >= 3:
        interior = (norm_ac[:, 1:-1] >= norm_ac[:, :-2]) & (norm_ac[:, 1:-1] >= norm_ac[:, 2:])
        masked = np.where(interior, norm_ac[:, 1:-1], -1.0)
        best_rel = np.argmax(masked, axis=1)
        best_val = masked[np.arange(n_frames), best_rel]
        has_peak = best_val > 0.0
        best_idx = best_rel + 1
    else:
        best_idx = np.argmax(norm_ac, axis=1)
        best_val = norm_ac[np.arange(n_frames), best_idx]
        has_peak = best_val > 0.0

    ac_peak = np.where(has_peak, np.clip(best_val, 0.0, 1.0), 0.0)

    # Voicing gate for F0: never fabricate F0 on unvoiced or silent frames
    voice_db_floor = max(float(np.max(db)) - 42.0, -68.0)
    voiced = has_peak & (ac_peak >= 0.45) & (db >= voice_db_floor)
    for i in np.flatnonzero(voiced):
        k = int(best_idx[i])
        tau = float(lags[k])
        if 0 < k < len(lags) - 1:
            y0, y1, y2 = norm_ac[i, k - 1], norm_ac[i, k], norm_ac[i, k + 1]
            d2 = y0 - 2.0 * y1 + y2
            if abs(d2) > 1e-9:
                tau += float(np.clip(0.5 * (y0 - y2) / d2, -0.5, 0.5))
        hz = ANALYSIS_SR / max(1.0, tau)
        if F0_MIN_HZ <= hz <= F0_MAX_HZ:
            f0_hz[i] = hz

    return ac_peak, f0_hz


def extract_features(
    samples: np.ndarray,
    sr: int,
    origin_sample: int = 0,
    remainder_samples: int = 0,
    clipped_samples: int = 0,
    *, measure_background: bool = False,
) -> dict:
    """Compute inspectable 10 ms DSP feature trajectories without WORLD or neural models."""
    x = np.asarray(samples, dtype=np.float64)
    if x.ndim != 1:
        raise ValueError("Expected 1-D mono waveform")
    if sr < 16000 or sr % 100 != 0:
        raise ValueError(f"Unsupported sample rate: {sr}")
    hop_samples = sr // 100
    n_frames = len(x) // hop_samples
    if n_frames < 1:
        raise ValueError("Need at least one 10 ms frame")
    rem = int(remainder_samples + (len(x) - n_frames * hop_samples))
    x = x[: n_frames * hop_samples]

    # Exact 10 ms hop RMS in dBFS on original waveform
    hops_orig = x.reshape(n_frames, hop_samples)
    db = 10.0 * np.log10(np.maximum(1e-12, np.mean(hops_orig**2, axis=1)))

    # Resample to common 16 kHz analysis grid so 16/24/48 kHz share identical 0-8 kHz features
    if sr == ANALYSIS_SR:
        x16 = x.copy()
    else:
        g = gcd(sr, ANALYSIS_SR)
        x16 = resample_poly(x, ANALYSIS_SR // g, sr // g)
        target_len = n_frames * ANALYSIS_HOP
        if len(x16) < target_len:
            x16 = np.pad(x16, (0, target_len - len(x16)), mode="edge")
        else:
            x16 = x16[:target_len]

    # 1. STFT power & cepstrally liftered 24-ERB spectral shape (mean-centered dB)
    win_frames = _frame_windows(x16, n_frames, WIN_SAMPLES) * HANN_25MS[None, :]
    spec_c = np.fft.rfft(win_frames, n=N_FFT, axis=1)
    pow_spec = np.maximum(1e-14, (spec_c.real**2 + spec_c.imag**2) / HANN_25MS_NORM)
    log_pow = 10.0 * np.log10(pow_spec)

    cep = np.fft.irfft(log_pow, n=N_FFT, axis=1)[:, : N_FFT // 2 + 1]
    smooth_log_pow = np.fft.rfft(
        np.concatenate([cep * CEPSTRUM_MASK[None, :], cep[:, -2:0:-1] * CEPSTRUM_MASK[-2:0:-1][None, :]], axis=1),
        n=N_FFT,
        axis=1,
    ).real
    smooth_lin_pow = np.power(10.0, 0.1 * np.clip(smooth_log_pow, -140.0, 60.0))
    erb_db = 10.0 * np.log10(np.maximum(1e-14, smooth_lin_pow @ ERB_FB.T))
    shape = erb_db - erb_db.mean(axis=1, keepdims=True)

    # 2. Sub-band positive onset flux (6 bands) + gain/padding-invariant relative level
    band_dbs = []
    for lo_hz, hi_hz in ONSET_BANDS_HZ:
        mask = (FFT_FREQS >= lo_hz) & (FFT_FREQS < hi_hz)
        band_dbs.append(10.0 * np.log10(np.maximum(1e-14, pow_spec[:, mask].mean(axis=1))))
    band_db_arr = np.column_stack(band_dbs)  # (N, 6)
    prev_band_db = np.vstack([band_db_arr[:1], band_db_arr[:-1]])
    flux_pos = np.maximum(0.0, band_db_arr - prev_band_db)

    peak_db = float(np.max(db))
    active_mask = db >= max(peak_db - 35.0, -70.0)
    ref_active_db = float(np.percentile(db[active_mask], 85)) if np.any(active_mask) else -35.0
    rel_db = np.clip(db - ref_active_db, -45.0, 15.0)
    onset = np.column_stack([flux_pos, rel_db])  # (N, 7)

    # 3. Periodicity, ZCR, and high-low spectral tilt + optional F0 (with NaN preservation)
    ac_peak, f0_hz = _autocorr_periodicity(x16, n_frames, db)
    hops16 = x16.reshape(n_frames, ANALYSIS_HOP)
    signs = hops16 >= 0.0
    zcr = np.mean(signs[:, 1:] != signs[:, :-1], axis=1)
    lo_mask = (FFT_FREQS >= 120.0) & (FFT_FREQS < 1500.0)
    hi_mask = (FFT_FREQS >= 2500.0) & (FFT_FREQS < 7500.0)
    tilt_db = (
        10.0 * np.log10(np.maximum(1e-14, pow_spec[:, hi_mask].mean(axis=1)))
        - 10.0 * np.log10(np.maximum(1e-14, pow_spec[:, lo_mask].mean(axis=1)))
    ) * 0.1
    periodicity = np.column_stack([ac_peak, zcr, tilt_db])  # (N, 3)

    # Utterance-relative pitch in semitones (NaN where F0 could not be measured)
    voiced_f0 = f0_hz[np.isfinite(f0_hz)]
    if len(voiced_f0) > 0:
        med_f0 = float(np.median(voiced_f0))
        pitch_st = np.where(np.isfinite(f0_hz), 12.0 * np.log2(np.maximum(f0_hz, 1.0) / med_f0), np.nan)
    else:
        med_f0 = None
        pitch_st = np.full(n_frames, np.nan, dtype=np.float64)

    # 4. Local transition slopes (+/- 20 ms)
    transition = _regression_delta(np.column_stack([shape, rel_db[:, None], ac_peak[:, None]]))  # (N, 26)

    # Adaptive silence & recording condition diagnostics
    p10_db = float(np.percentile(db, 10))
    dyn_range = peak_db - p10_db
    if peak_db < -62.0:
        silence_thresh_db = -58.0
    elif dyn_range >= 18.0:
        silence_thresh_db = float(np.clip(p10_db + 5.5, -62.0, ref_active_db - 18.0))
    else:
        silence_thresh_db = float(min(-58.0, peak_db - 22.0))

    # Flatness of spectrum for noise vs speech discrimination
    spectral_flatness = np.exp(np.mean(np.log(pow_spec[:, 3:240]), axis=1)) / np.maximum(
        1e-14, np.mean(pow_spec[:, 3:240], axis=1)
    )

    diagnostics = dict(
        peak_db=peak_db,
        p10_db=p10_db,
        ref_active_db=ref_active_db,
        estimated_snr_db=float(ref_active_db - p10_db),
        silence_threshold_db=silence_thresh_db,
        clipped_samples=int(clipped_samples),
        dc_offset=float(np.mean(x)),
        voiced_frames=int(np.sum(np.isfinite(f0_hz))),
        unvoiced_or_silent_frames=int(np.sum(~np.isfinite(f0_hz))),
        median_f0_hz=med_f0,
    )

    for arr in (db, shape, onset, periodicity, transition, spectral_flatness):
        if not np.isfinite(arr).all():
            raise ValueError("Non-finite DSP feature encountered")

    result = dict(
        sr=sr,
        hop_samples=hop_samples,
        origin_sample=int(origin_sample),
        analyzed_end_sample=int(origin_sample + n_frames * hop_samples),
        remainder_samples=rem,
        n_frames=n_frames,
        db=db,
        rel_db=rel_db,
        shape=shape,
        onset=onset,
        periodicity=periodicity,
        transition=transition,
        f0_hz=f0_hz,
        pitch_st=pitch_st,
        spectral_flatness=spectral_flatness,
        diagnostics=diagnostics,
    )
    if measure_background:
        # Use pre-lifter band power so a filled-in valley cannot masquerade
        # as evidence for a neighboring band. Nothing is subtracted from PCM.
        levels = 10 * np.log10(np.maximum(1e-14, pow_spec @ ERB_FB.T))
        quiet = db <= np.quantile(db, 0.20)
        excess = levels - np.median(levels[quiet], axis=0)
        result["band_excess_db"] = np.max((excess[:, :-1] + excess[:, 1:]) * 0.5, axis=1)
    return result


def measure_wav(
    path: Path | str,
    start_sample: int = 0,
    end_sample: int | None = None,
    *, measure_background: bool = False,
) -> dict:
    w = read_wav_pcm16(path, start_sample=start_sample, end_sample=end_sample)
    feats = extract_features(
        w["samples"],
        w["sr"],
        origin_sample=w["origin_sample"],
        remainder_samples=w["remainder_samples"],
        clipped_samples=w["clipped_samples"],
        measure_background=measure_background,
    )
    feats["total_wav_samples"] = w["total_wav_samples"]
    feats["requested_end_sample"] = w["requested_end_sample"]
    feats["rounding_rule"] = w["rounding_rule"]
    feats["wav_sha256"] = w["wav_sha256"]
    feats["leakage_signature"] = w["leakage_signature"]
    return feats
