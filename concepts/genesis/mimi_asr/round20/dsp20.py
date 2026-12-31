"""Pure-DSP frontend for MIMI R20 (16 kHz / 48 kHz mono PCM16 WAV -> 24-band Mel log-power + physics).

Zero neural weights, zero external ML libraries (NumPy + stdlib only).
Exact algorithmic twin of `rust_r20/src/dsp.rs`.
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
FEAT_DIM = N_CEP * 3 + 5  # 16 DCT cepstra (c1..c16) + 16 d1 + 16 d2 + 5 physics = 53

# Anti-aliased low-pass FIR for 48 kHz -> 16 kHz decimation (symmetric 9-tap, sum = 1.0)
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
    """Pure-DSP resampling to 16 kHz (exact FIR decimation for 48 kHz, linear fallback otherwise)."""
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


def _frame_harmonicity(frame: np.ndarray) -> float:
    """Normalized autocorrelation peak over human pitch lags 32..200 (80..500 Hz @ 16 kHz)."""
    f0 = frame - frame.mean()
    energy = float(np.dot(f0, f0))
    if energy < 1e-9:
        return 0.0
    # Compute autocorrelation via FFT for speed and exactness
    n = len(f0)
    spec = np.fft.rfft(f0, n=1024)
    ac = np.fft.irfft(spec * np.conj(spec), n=1024)[:201]
    if ac[0] <= 1e-12:
        return 0.0
    # Compensate linear triangular taper of unbiased autocorrelation slightly
    lags = np.arange(32, 201, dtype=np.float64)
    taper = np.maximum(0.5, 1.0 - lags / float(n))
    norm_ac = ac[32:201] / (ac[0] * taper)
    peak = float(np.max(norm_ac))
    return float(max(0.0, min(1.0, peak)))


def extract_raw_frames(x16: np.ndarray) -> dict[str, np.ndarray]:
    """Extract per-10ms-frame Mel log-power and physical acoustic scalars.

    Returns dict with:
      - mel: float64[T, 24] log Mel power
      - log_rms: float64[T] log frame RMS
      - harm: float64[T] harmonicity in [0, 1]
      - zcr: float64[T] zero-crossing rate in [0, 1]
      - flux: float64[T] positive spectral flux
    """
    x = np.asarray(x16, dtype=np.float64)
    if len(x) < FRAME_LEN:
        x = np.pad(x, (0, FRAME_LEN - len(x)))
    n_frames = 1 + (len(x) - FRAME_LEN) // HOP_LEN
    mel = np.zeros((n_frames, N_MELS), dtype=np.float64)
    log_rms = np.zeros(n_frames, dtype=np.float64)
    harm = np.zeros(n_frames, dtype=np.float64)
    zcr = np.zeros(n_frames, dtype=np.float64)
    flux = np.zeros(n_frames, dtype=np.float64)

    prev_log_mag = None
    for t in range(n_frames):
        s = t * HOP_LEN
        raw = x[s : s + FRAME_LEN]
        rms = math.sqrt(float(np.mean(raw * raw)) + 1e-12)
        log_rms[t] = math.log(rms + 1e-7)
        harm[t] = _frame_harmonicity(raw)
        # Zero-crossing rate on raw un-emphasized frame
        zcr[t] = float(np.mean((raw[1:] * raw[:-1]) < 0.0))

        # Pre-emphasis + Hann window + 512-pt FFT
        pe = np.empty_like(raw)
        pe[0] = raw[0]
        pe[1:] = raw[1:] - PRE_EMPH * raw[:-1]
        spec = np.fft.rfft(pe * HANN_WIN, n=N_FFT)
        pwr = (spec.real * spec.real + spec.imag * spec.imag) / float(N_FFT)
        mb = MEL_BANK @ pwr
        log_mb = np.log(mb + 1e-10)
        mel[t] = log_mb

        if prev_log_mag is not None:
            diff = log_mb - prev_log_mag
            flux[t] = float(np.mean(np.maximum(0.0, diff)))
        prev_log_mag = log_mb

    return {
        "mel": mel,
        "log_rms": log_rms,
        "harm": harm,
        "zcr": zcr,
        "flux": flux,
    }


def compute_deltas(seq: np.ndarray, width: int = 2) -> np.ndarray:
    """Standard regression delta over ±width frames (edge-clamped)."""
    T, D = seq.shape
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
    speech_mask: np.ndarray | None = None,
) -> np.ndarray:
    """Assemble 53-dim DSP feature matrix [dct16(16), d1(16), d2(16), rel_rms, 3*d_rel_rms, harm, 4*zcr, flux]."""
    T = mel_canon.shape[0]
    if T == 0:
        return np.zeros((0, FEAT_DIM), dtype=np.float64)
    # Relative RMS anchored to p95 of active speech frames (immune to arbitrary silence padding!)
    if speech_mask is not None and np.any(speech_mask):
        ref_rms = float(np.percentile(log_rms[speech_mask], 95))
    else:
        ref_rms = float(np.percentile(log_rms, 95))
    rel_rms = np.clip((log_rms - ref_rms) / 6.0, -3.0, 1.0)
    d_rms = compute_deltas(rel_rms[:, None], width=2)[:, 0] * 3.0

    cep = mel_canon @ DCT_MAT.T
    d1 = compute_deltas(cep, width=2)
    d2 = compute_deltas(d1, width=2)
    phys = np.stack([rel_rms, d_rms, harm, zcr * 4.0, np.clip(flux, 0.0, 4.0)], axis=1)
    return np.concatenate([cep, d1, d2, phys], axis=1)
