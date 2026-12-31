"""FS01 Periodic / Aperiodic Dual-Stream Pure-DSP Frontend for MIMI R21.

Zero neural weights, zero external ML libraries (NumPy + stdlib only).
Exact algorithmic twin of `rust_r21/src/main.rs`.

Upgrades over R20 (`dsp20.py`):
  1. Joint harmonicity + sub-sample F0 estimation from the existing 1024-pt FFT autocorrelation (0 extra FFTs).
  2. FS01 Periodic stream: F0 Harmonic-Comb Mel spectrum (`mel_comb`) attenuating inter-harmonic noise by -26 dB.
  3. FS01 Aperiodic stream: 10-25 ms high-frequency transient burst innovation (`burst`) preserving unvoiced
     stops/fricatives (`k, t, p, s, sh`) against slow gusts and 2.5-7 Hz modulated noise.
  4. 54-dim feature vector: `[dct16(16), d1(16), d2(16), rel_rms, 3*d_rel_rms, harm, 4*zcr, flux, burst]`.
"""

from __future__ import annotations

import math
import wave
from pathlib import Path
import numpy as np

SR = 16000
FRAME_LEN = 400   # 25 ms @ 16 kHz
HOP_LEN = 160     # 10 ms @ 16 kHz
N_FFT = 512
N_BINS = N_FFT // 2 + 1  # 257
N_MELS = 24
N_CEP = 16
F_MIN = 120.0
F_MAX = 7600.0
PRE_EMPH = 0.95
FEAT_DIM = N_CEP * 3 + 6  # 16 DCT cepstra + 16 d1 + 16 d2 + 6 physics = 54

DECIM3_FIR = np.array(
    [0.014, 0.046, 0.118, 0.202, 0.240, 0.202, 0.118, 0.046, 0.014],
    dtype=np.float64,
)


def _hz_to_mel(hz: float) -> float:
    return 2595.0 * math.log10(1.0 + hz / 700.0)


def _mel_to_hz(mel: float) -> float:
    return 700.0 * (10.0 ** (mel / 2595.0) - 1.0)


def build_mel_bank(
    n_mels: int = N_MELS,
    n_fft: int = N_FFT,
    sr: int = SR,
    f_min: float = F_MIN,
    f_max: float = F_MAX,
) -> tuple[np.ndarray, np.ndarray]:
    """Return (bank[n_mels, n_bins], center_hz[n_mels])."""
    m_lo = _hz_to_mel(f_min)
    m_hi = _hz_to_mel(f_max)
    m_pts = np.linspace(m_lo, m_hi, n_mels + 2)
    hz_pts = np.array([_mel_to_hz(float(m)) for m in m_pts], dtype=np.float64)
    bin_hz = sr / float(n_fft)
    freqs = np.arange(n_fft // 2 + 1, dtype=np.float64) * bin_hz
    bank = np.zeros((n_mels, n_fft // 2 + 1), dtype=np.float64)
    for m in range(n_mels):
        f_l, f_c, f_r = hz_pts[m], hz_pts[m + 1], hz_pts[m + 2]
        up = (freqs - f_l) / max(1e-9, f_c - f_l)
        dn = (f_r - freqs) / max(1e-9, f_r - f_c)
        w = np.maximum(0.0, np.minimum(up, dn))
        s = w.sum()
        if s > 1e-12:
            w /= s
        bank[m] = w
    return bank, hz_pts[1:-1]


MEL_BANK, MEL_CENTER_HZ = build_mel_bank()
BIN_HZ = SR / float(N_FFT)
BIN_FREQS = np.arange(N_BINS, dtype=np.float64) * BIN_HZ
HANN_WIN = 0.5 - 0.5 * np.cos(2.0 * np.pi * np.arange(FRAME_LEN, dtype=np.float64) / FRAME_LEN)

# Orthonormal DCT-II basis for c1..c16 (excludes c0 so formant shape is decoupled from frame loudness)
_DCT_K = np.arange(1, N_CEP + 1, dtype=np.float64)[:, None]
_DCT_N = np.arange(N_MELS, dtype=np.float64)[None, :]
DCT_MAT = np.cos(np.pi * _DCT_K * (_DCT_N + 0.5) / float(N_MELS)) * math.sqrt(2.0 / float(N_MELS))
DCT_SQ = DCT_MAT * DCT_MAT


def read_wav_16k(path: str | Path) -> np.ndarray:
    """Read mono PCM16 WAV (16 kHz or 48 kHz) and return float64 array in [-1, 1] at 16 kHz."""
    with wave.open(str(path), "rb") as wf:
        sr = wf.getframerate()
        ch = wf.getnchannels()
        sw = wf.getsampwidth()
        raw = wf.readframes(wf.getnframes())
    if sw != 2:
        raise ValueError(f"expected PCM16 WAV, got sampwidth={sw}")
    x = np.frombuffer(raw, dtype="<i2").astype(np.float64) / 32768.0
    if ch > 1:
        x = x.reshape(-1, ch).mean(axis=1)
    return resample_to_16k(x, sr)


def resample_to_16k(x: np.ndarray, sr: int) -> np.ndarray:
    """Pure-DSP resampling to 16 kHz (exact 9-tap FIR decimation for 48 kHz)."""
    x = np.asarray(x, dtype=np.float64)
    if sr == SR:
        return x.copy()
    if sr == 48000:
        if len(x) < len(DECIM3_FIR):
            return x[::3].copy()
        y = np.convolve(x, DECIM3_FIR, mode="same")
        return y[::3].copy()
    if sr <= 0:
        raise ValueError(f"invalid sample rate {sr}")
    n_out = max(1, int(round(len(x) * SR / float(sr))))
    pos = np.linspace(0.0, max(0.0, len(x) - 1.0), n_out)
    idx = np.floor(pos).astype(np.int64)
    frac = pos - idx
    idx2 = np.minimum(len(x) - 1, idx + 1)
    return x[idx] * (1.0 - frac) + x[idx2] * frac


def _frame_harm_and_f0(frame: np.ndarray) -> tuple[float, float]:
    """Return (harmonicity in [0, 1], f0_hz) from unbiased autocorrelation over lags 32..200 (80..500 Hz)."""
    f0 = frame - frame.mean()
    energy = float(np.dot(f0, f0))
    if energy < 1e-9:
        return 0.0, 0.0
    n = len(f0)
    spec = np.fft.rfft(f0, n=1024)
    ac = np.fft.irfft(spec * np.conj(spec), n=1024)[:202]
    if ac[0] <= 1e-12:
        return 0.0, 0.0
    lags = np.arange(32, 201, dtype=np.float64)
    taper = np.maximum(0.5, 1.0 - lags / float(n))
    norm_ac = ac[32:201] / (ac[0] * taper)
    best_i = int(np.argmax(norm_ac))
    peak = float(max(0.0, min(1.0, norm_ac[best_i])))
    lag = 32.0 + float(best_i)
    # 3-point parabolic refinement for clean sub-sample F0
    if 0 < best_i < len(norm_ac) - 1:
        y_l = float(norm_ac[best_i - 1])
        y_c = float(norm_ac[best_i])
        y_r = float(norm_ac[best_i + 1])
        denom = y_l - 2.0 * y_c + y_r
        if abs(denom) > 1e-9:
            shift = max(-0.5, min(0.5, 0.5 * (y_l - y_r) / denom))
            lag += shift
    f0_hz = float(SR) / lag if peak >= 0.25 else 0.0
    return peak, f0_hz


def _harmonic_comb_mel(pwr: np.ndarray, f0_hz: float) -> np.ndarray:
    """Evaluate FS01 Periodic Mel log-power strictly along F0 harmonic comb teeth (rejects inter-harmonic noise)."""
    if f0_hz < 75.0 or f0_hz > 520.0:
        return np.log(MEL_BANK @ pwr + 1e-10)
    half_bw = max(32.0, 0.24 * f0_hz)
    # Distance of every FFT bin to the nearest harmonic k * f0_hz (k >= 1)
    k_near = np.maximum(1.0, np.round(BIN_FREQS / f0_hz))
    dist = np.abs(BIN_FREQS - k_near * f0_hz)
    w_comb = np.where(
        dist < half_bw,
        0.05 + 0.95 * 0.5 * (1.0 + np.cos(np.pi * dist / half_bw)),
        0.05,
    )
    # Normalize each Mel filter by its comb pass-weight so flat harmonic spectra suffer zero tilt bias
    num = MEL_BANK @ (pwr * w_comb)
    den = np.maximum(0.05, MEL_BANK @ w_comb)
    return np.log(num / den + 1e-10)


def extract_raw_frames(x16: np.ndarray) -> dict[str, np.ndarray]:
    """Extract per-10ms-frame dual-stream Mel log-power (total + F0 comb) and physical scalars.

    Returns dict with:
      - mel: float64[T, 24] total log Mel power
      - mel_comb: float64[T, 24] F0 harmonic-comb log Mel power (equals mel on unvoiced frames)
      - log_rms: float64[T] log frame RMS
      - harm: float64[T] harmonicity in [0, 1]
      - f0_hz: float64[T] estimated pitch in Hz (0 on unvoiced frames)
      - zcr: float64[T] zero-crossing rate in [0, 1]
      - flux: float64[T] positive spectral flux
      - burst: float64[T] high-frequency 10-25 ms aperiodic transient burst innovation
    """
    x = np.asarray(x16, dtype=np.float64)
    if len(x) < FRAME_LEN:
        x = np.pad(x, (0, FRAME_LEN - len(x)))
    n_frames = 1 + (len(x) - FRAME_LEN) // HOP_LEN
    mel = np.zeros((n_frames, N_MELS), dtype=np.float64)
    mel_comb = np.zeros((n_frames, N_MELS), dtype=np.float64)
    log_rms = np.zeros(n_frames, dtype=np.float64)
    harm = np.zeros(n_frames, dtype=np.float64)
    f0_hz = np.zeros(n_frames, dtype=np.float64)
    zcr = np.zeros(n_frames, dtype=np.float64)
    flux = np.zeros(n_frames, dtype=np.float64)
    burst = np.zeros(n_frames, dtype=np.float64)

    prev_log_mag = None
    prev2_log_mag = None
    for t in range(n_frames):
        s = t * HOP_LEN
        raw = x[s : s + FRAME_LEN]
        rms = math.sqrt(float(np.mean(raw * raw)) + 1e-12)
        log_rms[t] = math.log(rms + 1e-7)
        h_val, f0_val = _frame_harm_and_f0(raw)
        harm[t] = h_val
        f0_hz[t] = f0_val
        zcr[t] = float(np.mean((raw[1:] * raw[:-1]) < 0.0))

        pe = np.empty_like(raw)
        pe[0] = raw[0]
        pe[1:] = raw[1:] - PRE_EMPH * raw[:-1]
        spec = np.fft.rfft(pe * HANN_WIN, n=N_FFT)
        pwr = (spec.real * spec.real + spec.imag * spec.imag) / float(N_FFT)
        mb = MEL_BANK @ pwr
        log_mb = np.log(mb + 1e-10)
        mel[t] = log_mb
        if h_val >= 0.32 and f0_val >= 75.0:
            mel_comb[t] = _harmonic_comb_mel(pwr, f0_val)
        else:
            mel_comb[t] = log_mb

        if prev_log_mag is not None:
            diff = log_mb - prev_log_mag
            flux[t] = float(np.mean(np.maximum(0.0, diff)))
            # High-frequency transient burst innovation (bands 12..23, ~1.6..7.6 kHz)
            base_hi = np.minimum(prev_log_mag[12:], prev2_log_mag[12:]) if prev2_log_mag is not None else prev_log_mag[12:]
            burst[t] = float(np.mean(np.maximum(0.0, log_mb[12:] - base_hi)))
        prev2_log_mag = prev_log_mag
        prev_log_mag = log_mb

    return {
        "mel": mel,
        "mel_comb": mel_comb,
        "log_rms": log_rms,
        "harm": harm,
        "f0_hz": f0_hz,
        "zcr": zcr,
        "flux": flux,
        "burst": burst,
    }


def compute_deltas(seq: np.ndarray, width: int = 2) -> np.ndarray:
    """Standard regression delta over ±width frames (edge-clamped)."""
    T, _ = seq.shape
    if T == 0:
        return np.zeros_like(seq)
    denom = 2.0 * sum(k * k for k in range(1, width + 1))
    out = np.zeros_like(seq)
    for k in range(1, width + 1):
        fwd = np.vstack([seq[k:], np.repeat(seq[-1:], min(k, T), axis=0)])[:T]
        bwd = np.vstack([np.repeat(seq[:1], min(k, T), axis=0), seq[:-k]])[:T]
        out += k * (fwd - bwd)
    return out / denom


def assemble_features(
    mel_canon: np.ndarray,
    log_rms: np.ndarray,
    harm: np.ndarray,
    zcr: np.ndarray,
    flux: np.ndarray,
    burst: np.ndarray,
    speech_mask: np.ndarray | None = None,
) -> np.ndarray:
    """Assemble 54-dim DSP features [dct16(16), d1(16), d2(16), rel_rms, 3*d_rms, harm, 4*zcr, flux, burst]."""
    T = mel_canon.shape[0]
    if T == 0:
        return np.zeros((0, FEAT_DIM), dtype=np.float64)
    if speech_mask is not None and np.any(speech_mask):
        ref_rms = float(np.percentile(log_rms[speech_mask], 95))
    else:
        ref_rms = float(np.percentile(log_rms, 95))
    rel_rms = np.clip((log_rms - ref_rms) / 6.0, -3.0, 1.0)
    d_rms = compute_deltas(rel_rms[:, None], width=2)[:, 0] * 3.0

    cep = mel_canon @ DCT_MAT.T
    d1 = compute_deltas(cep, width=2)
    d2 = compute_deltas(d1, width=2)
    phys = np.stack(
        [rel_rms, d_rms, harm, zcr * 4.0, np.clip(flux, 0.0, 4.0), np.clip(burst, 0.0, 4.0)],
        axis=1,
    )
    return np.concatenate([cep, d1, d2, phys], axis=1)
