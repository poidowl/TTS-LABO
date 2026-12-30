"""Build paired speech mixtures, plus an independent synthetic challenge."""

import ambient16 as amb
import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly


def assignment(directory, n, seed):
    # Round-robin category balance, sampling without reuse. Fix before scoring.
    rng = np.random.default_rng(seed)
    items = {k: [] for k in amb.GROUPS}
    for _, k, p, source in amb.paths(directory, [4, 5]):
        items[k].append((k, p, source))
    for choices in items.values():
        rng.shuffle(choices)
    chosen = []
    while len(chosen) < n:
        for k in rng.permutation(amb.GROUPS):
            if len(chosen) < n:
                chosen.append(items[k].pop())
    rng.shuffle(chosen)
    return chosen


def combine(x, a, offset, snr):
    if x.dtype != np.int16 or x.ndim != 1:
        raise ValueError("expected mono PCM16")
    v = x.astype(float)
    bed = a[(np.arange(len(x)) + offset) % len(a)]

    def rms(z):
        return np.sqrt(np.mean(z * z))

    if min(rms(v), rms(bed)) <= 0:
        raise ValueError("empty source")
    y = v + bed * (rms(v) / rms(bed) * 10 ** (-snr / 20))
    limit = 32766.0 / np.max(np.abs(y))
    for gain in (min(1.0, limit), limit):
        pcm = np.rint(y * gain).astype("<i2")
        distance = 20 * np.log10(rms(v) / rms(pcm / gain - v))
        if abs(distance - snr) < 0.02:
            return pcm
    raise ValueError("target SNR not reached after quantization")


def mixed(voice, background, seed, snr):
    rate, x = wavfile.read(voice)
    if rate != 16000:
        raise ValueError("unexpected speech rate")
    r, y = amb.read(background)
    a = resample_poly(y.astype(float), rate, r)
    offset = np.random.default_rng(seed).integers(len(a))
    return rate, combine(x, a, offset, snr)


def artificial(kind, i, seed):
    """Exactly the same components used alone and together. No human audio."""
    rate = 16000
    rng = np.random.default_rng(seed + i)
    t = np.arange(5 * rate) / rate
    pulse = (
        0.14
        * rng.standard_normal(len(t))
        * (0.5 + 0.5 * np.cos(2 * np.pi * (3 + i % 4) * t)) ** 4
    )
    pulse[(t < 1) | (t >= 4)] = 0.0
    tone = (
        np.sqrt(2)
        * 0.03
        * np.sin(2 * np.pi * (1023 + 100 * (i // 4)) * t + rng.uniform(0, 2 * np.pi))
    )
    x = {"pulse": pulse, "tone": tone, "both": pulse + tone}[kind]
    pcm = np.rint(32768 * x)
    if np.max(abs(pcm)) > 32767:
        raise ValueError("clipped control")
    return rate, pcm.astype("<i2")
