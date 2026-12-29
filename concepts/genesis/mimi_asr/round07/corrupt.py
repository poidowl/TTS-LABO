"""Deterministic paired tests. None of these labels go to the recognizer."""

import hashlib
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read, write
from scipy.signal import butter, sosfilt

SEED = 122907
BANDS = {
    "white": (100, 7500),
    "pink": (80, 7400),
    "fan": (60, 480),
    "hiss": (3000, 7000),
    "swell": (80, 7400),
    "hum": (30, 1200),
    "gust": (120, 5600),
    "motor": (50, 1800),
}
CONTROL = [
    "silence",
    "white",
    "pink",
    "fan",
    "hiss",
    "swell",
    "hum",
    "gust",
    "motor",
    "tone",
    "warble",
    "sweep",
    "claps",
]
PER_CONTROL = 8


def assignments(count, seed=SEED):
    """Balanced with a random remainder and random permutation of rows."""
    rng = np.random.default_rng(seed)
    labels = list(BANDS)
    whole, tail = divmod(count, len(labels))
    names = labels * whole + rng.permutation(labels)[:tail].tolist()
    return rng.permutation(names).tolist()


def background(kind, sr, count, seed):
    """Band-limited artificial interference, not a field recording."""
    t = np.arange(count) / sr
    rng = np.random.default_rng(seed)
    a = rng.standard_normal(count)
    phi = rng.uniform(0, 2 * np.pi)
    rate = rng.uniform(0.45, 1.7)
    freq = rng.uniform(90, 275)
    am = 0.60 + 0.45 * np.sin(2 * np.pi * rate * t + phi)
    if kind == "silence":
        return np.zeros_like(a)
    if kind == "tone":
        return np.sin(2 * np.pi * freq * t + phi)
    if kind == "warble":
        return am * np.sin(2 * np.pi * freq * t + phi)
    if kind == "sweep":
        return am * np.sin(2 * np.pi * freq * (t + t**2) + phi)
    if kind == "claps":
        return a * sum(
            np.exp(-abs(t - s) / 0.032) for s in rng.uniform(0.1, t[-1] - 0.1, 4)
        )
    if kind == "pink":
        a = np.fft.irfft(
            np.fft.rfft(a) * np.maximum(np.fft.rfftfreq(count, 1 / sr), 80) ** -0.5,
            n=count,
        )
    a = sosfilt(butter(4, BANDS[kind], fs=sr, btype="bandpass", output="sos"), a)
    if kind == "swell":
        a *= am
    if kind == "hum":
        f = float(rng.choice([100, 120]))
        a += 1.5 * np.sin(2 * np.pi * f * t + phi) + 0.8 * np.sin(4 * np.pi * f * t)
    if kind == "gust":
        # Irregular, asymmetric onsets on multiple time scales.
        grid = np.arange(0, t[-1] + 0.24, 0.24)
        a *= np.interp(t, grid, rng.uniform(0.08, 1.0, len(grid)) ** 2) + 0.04
    if kind == "motor":
        phase = 2 * np.pi * np.cumsum((freq + 0.05 * freq * np.sin(1.4 * t + phi)) / sr)
        a += am * (np.sin(phase) + 0.5 * np.sin(2 * phase) + 0.25 * np.sin(3 * phase))
    return a


def pcm16(x, peak=32766.0):
    return np.rint(x * min(1.0, peak / max(1.0, np.max(abs(x))))).astype("<i2")


def mix(samples, sr, kind, seed, snr_db=10):
    """Use the RMS of the entire waveform including any pauses."""
    if (
        samples.dtype != np.int16
        or samples.ndim != 1
        or sr < 16000
        or kind not in BANDS
    ):
        raise ValueError("expected a named condition and mono PCM16 >=16 kHz")
    a = background(kind, sr, len(samples), seed)
    x = samples.astype(float)
    if not np.any(x):
        raise ValueError("undefined SNR on silence")
    a *= np.linalg.norm(x) / np.linalg.norm(a) * 10 ** (-snr_db / 20)
    v = x + a
    scale = min(1.0, 32766 / max(1.0, np.max(abs(v))))
    out = pcm16(v)
    residual = np.linalg.norm(out / scale - x)
    if not residual or abs(20 * np.log10(np.linalg.norm(x) / residual) - snr_db) > 0.02:
        raise ValueError("target SNR not attained after PCM quantization")
    return out


def realization(wav, kind, i, seed=SEED, snr=10):
    sr, x = read(wav)
    return sr, mix(x, sr, kind, seed * 10000 + i, snr)


def controls(seed=SEED):
    sr = 16000
    for k in CONTROL:
        for i in range(PER_CONTROL):
            x = background(k, sr, 3 * sr, seed * 10000 + 5000 + i)
            y = np.rint(x / max(abs(x).max(), 1e-8) * 15000).astype("<i2")
            yield k, i, sr, y


def save(dst, sr, pcm):
    """Private temporary input. Hash the full WAV, including its header."""
    path = Path(dst)
    write(path, sr, pcm)
    return hashlib.sha256(path.read_bytes()).hexdigest()
