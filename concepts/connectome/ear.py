"""Connectome 01: compare Bane trajectories through a toy auditory front end.
Usage: python ear.py synchronized_mono1.wav synchronized_mono2.wav > traces.csv
NumPy + SciPy. No F0 estimation, trained weights or input audio bundled.
"""
import csv
import sys
import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly, lfilter
from numpy.lib.stride_tricks import sliding_window_view as windows

SR = 48000
EDGES = 150 * 80 ** (np.arange(25) / 24)
STAGES = ('spectrum', 'filterbank', 'compressed')


def mono(path):
    rate, x = wavfile.read(path)
    if x.ndim != 1 or not (x.dtype == np.int16 or x.dtype.kind == 'f'):
        raise ValueError('Use mono PCM16 or floating point WAV')
    return resample_poly(x.astype(float) / (32768 if x.dtype == np.int16 else 1), SR, rate)


def frames(x):
    return windows(x, 960)[::240]


def bank(x):
    """Complex demodulation + four identical one-pole filters, approximate ERB widths."""
    t = np.arange(len(x)) / SR
    channels = []
    for fc in np.sqrt(EDGES[:-1] * EDGES[1:]):
        bw = 1.019 * 24.7 * (1 + 4.37 * fc / 1000)
        pole = np.exp(-2 * np.pi * bw / SR)
        y = x * np.exp(-2j * np.pi * fc * t)
        for _ in range(4):
            y = lfilter([1-pole], [1, -pole], y)
        channels.append(np.abs(y))
    return np.asarray(channels)


def features(x):
    win = np.hanning(961)[:-1]
    f = np.fft.rfftfreq(1024, 1 / SR)[:, None]
    power = abs(np.fft.rfft(frames(x) * win, 1024)) ** 2
    bands = power @ ((f >= EDGES[:-1]) & (f < EDGES[1:]))
    yield np.sqrt(bands)
    envelopes = bank(x)
    for exponent in (1., 0.3):
        yield np.stack([np.sqrt(frames(y ** (2 * exponent)) @ (win ** 2)) for y in envelopes], 1)


def rank(a):
    a = a / np.linalg.norm(a, axis=1, keepdims=True).clip(1e-15)
    z = windows(a, 17, axis=0)
    z = z - z.mean(2, keepdims=True)
    g = z.transpose(0, 2, 1) @ z
    energy = g.trace(axis1=1, axis2=2)
    return np.divide(energy**2, (g*g).sum((1, 2)),
                     out=np.full(len(g), np.nan), where=energy > 1e-15)


def analyze(x):
    if len(x) < 8640 or not np.isfinite(x).all():
        raise ValueError('Need finite samples spanning at least 180 ms')
    a, b, c = features(x)
    p = (a*a).sum(1)
    valid = np.median(windows(p, 17), 1) > p.max() * .001
    d = np.stack([rank(q) for q in (a, b, c)])
    d[:, ~valid] = np.nan
    return d


def compare(clips):
    d = np.stack([analyze(x) for x in clips])
    ok = np.isfinite(windows(d, 17, axis=2)).all((0, 1, 3))
    return 90 + 5 * np.arange(len(ok)), d[:, :, 16:] - d[:, :, :-16], ok


if __name__ == '__main__':
    t, dif, ok = compare([mono(path) for path in sys.argv[1:]])
    out = csv.writer(sys.stdout)
    out.writerow(['ms', 'common'] + [f'{i+1}_{s}' for i in range(len(dif)) for s in STAGES])
    for j, ms in enumerate(t):
        out.writerow([ms, int(ok[j]), *dif[:, :, j].ravel()])
