"""Paired controls, private audio only. Boundaries are for building scenes and
for diagnostic scoring. No recognition routine sees the cut points or labels.
"""

import itertools
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

SR = 16000
SEED = 122920
COUNT = 64
GROUPS = ("full", "quiet", "bed", "mixed10", "mixed0")
JSUT = range(711, 711 + COUNT)


def labels(path):
    end = 0
    for line in Path(path).with_suffix(".lab").read_text().splitlines():
        t, u, s = line.split()
        start, stop = [int(k) * 48000 // 10**7 for k in (t, u)]
        if start != end or stop <= start:
            raise ValueError("invalid alignment")
        end = stop
        p = s.split("-", 1)[1].split("+", 1)[0]
        if p not in ("sil", "pau", "_", "sp"):
            yield start, stop, p.lower() if p in ("I", "U") else p


def extract(path):
    rate, x = wavfile.read(path)
    if rate != 48000 or x.ndim != 1 or x.dtype != np.int16:
        raise ValueError("expected original JSUT PCM")
    seq = list(labels(path))
    for i in range(len(seq) - 5):
        run = seq[i : i + 6]
        a, b = run[0][0], run[-1][1]
        if (
            b > len(x)
            or b - a > 2 * rate
            or any(t[1] != u[0] for t, u in itertools.pairwise(run))
        ):
            continue
        return resample_poly(x[a:b].astype(float), SR, rate), [p for _, _, p in run]
    raise ValueError("missing six-phone span")


def rms(x):
    return np.sqrt(np.mean(x * x))


def scene(voice, i):
    """Vary pitch, phase, modulation rate, envelope timing and placement.
    The zero-speech control equals the quantized +10 dB background, sample for
    sample, including the gain of that particular trial.
    """
    rng = np.random.default_rng(SEED + i)
    t = np.arange(5 * SR) / SR
    hz = rng.uniform(320, 3000)
    rate = rng.uniform(2.5, 7.0)
    line = np.sqrt(2.0) * 0.03 * np.sin(2 * np.pi * hz * t + rng.uniform(0, 2 * np.pi))
    burst = (
        0.14
        * rng.normal(size=t.size)
        * (0.5 + 0.5 * np.cos(2 * np.pi * rate * t + rng.uniform(0, 2 * np.pi))) ** 4
    )
    burst[(t < 1.0) | (t >= 4.0)] = 0
    bg = line + burst
    a = int(rng.integers(SR, 4 * SR - len(voice) + 1))
    end = a + len(voice)
    voice = voice * min(1.0, 11500.0 / max(1.0, np.max(abs(voice))))
    speech = np.zeros(len(t))
    speech[a:end] = voice
    if rms(voice) <= 0:
        raise ValueError("silent voice")
    bg = bg * rms(voice) / rms(bg[a:end])

    def pcm(y):
        if np.max(abs(y)) > 32767:
            raise ValueError("overflow")
        return np.rint(y).astype("<i2")

    out = {}
    for db in (10, 0):
        bed = bg * 10.0 ** (-db / 20)
        mixed = speech + bed
        gain = min(1.0, 32766.0 / np.max(abs(mixed)), 32766.0 / np.max(abs(bed)))
        y = pcm(mixed * gain)
        actual = 20 * np.log10(rms(voice) / rms(y[a:end] / gain - voice))
        if abs(actual - db) >= 0.02:
            raise ValueError("SNR after PCM quantization")
        out[f"mixed{db}"] = y
        if db == 10:
            out["bed"] = pcm(bed * gain)
            out["quiet"] = pcm(speech * gain)
    return out, (a, end)
