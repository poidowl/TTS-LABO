"""Waveform controls for air-timing experiments. Not an audibility classifier."""
import argparse
import json

import numpy as np
from scipy.io import wavfile

windows = np.lib.stride_tricks.sliding_window_view


def measure(x):
    """20 ms Hann window, 2 ms hop. Track soft-compressed body and treble."""
    a = np.asarray(x, float)
    if a.ndim != 1 or len(a) < 7200 or not np.isfinite(a).all():
        raise ValueError('expected finite mono audio of at least 300 ms')
    power = abs(np.fft.rfft(windows(a, 480)[::48] * np.hanning(480))) ** 2
    bands = np.stack([power[:, 2:34].sum(1), power[:, 80:201].sum(1)])
    bands += bands.max() * 1e-5 + 1e-24
    body, high = bands / bands[0].max()
    air = high / np.sqrt(1 + body / .03)
    return np.stack([body ** .32, air ** .40])


def slopes(a, b):
    if a.shape != b.shape:
        raise ValueError('expected aligned excerpts')
    x = (a[:, 6:] - a[:, :-6])[:, 20:-20]
    y = windows(b[:, 6:] - b[:, :-6], x.shape[1], axis=1)
    scale = np.linalg.norm(x, axis=1)[:, None] * np.linalg.norm(y, axis=2)
    return np.einsum('it,ijt->ij', x, y) / np.maximum(1e-12, scale)


def compare(x, y, local=False):
    if len(x) != len(y):
        raise ValueError('expected equal lengths')
    a, b = measure(x), measure(y)
    c = slopes(a, b)
    j, k = map(int, c.argmax(1))
    corr = c.max(1)
    if local:
        if len(x) < 14400:
            raise ValueError('need at least 600 ms for local testing')
        if corr[0] < .90 or j in (0, 40):
            return dict(decision='hold')
        return locate(a[1, 20:-20], b[1, j:len(b[1])-40+j])
    delta = 2 * (k - j)
    if corr.min() < .55 or not (0 < j < 40 and 0 < k < 40):
        result = 'hold'
    else:
        result = 'keep' if abs(delta) < 6 else 'advance' if delta > 0 else 'delay'
    return dict(decision=result, lag_ms=delta, corr=corr.round(3).tolist())


def locate(a, b):
    """Find a 200 ms window of change and fit its local treble lag."""
    d = (a - b) ** 2
    err = np.convolve(d, np.ones(100), 'valid')
    t = int(err.argmax())
    level = float(err[t] / max(1e-12, np.sum(a ** 2)))
    if level < .001:
        return dict(decision='keep', error=level)
    ms = 2 * (t + 20 + 50) + 10
    t = max(10, min(t, len(d) - 110))
    cut = windows(b[t-10:t+110], 100)
    costs = np.sum((cut - a[t:t+100]) ** 2, axis=1)
    k = int(costs.argmin())
    lag = 2 * (k - 10)
    ratio = float(costs[k] / max(costs[10], 1e-12))
    result = 'hold' if abs(lag) < 6 or ratio > .65 else 'advance' if lag > 0 else 'delay'
    return dict(decision=result, lag_ms=lag, center_ms=ms, error=level, ratio=ratio)


def read(path):
    sr, x = wavfile.read(path)
    if sr != 24000 or x.ndim != 1 or len(x) > 30 * sr:
        raise ValueError('expected 24 kHz mono, at most 30 seconds')
    return x


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('reference')
    parser.add_argument('candidate')
    parser.add_argument('--local', action='store_true')
    args = parser.parse_args()
    print(json.dumps(compare(read(args.reference), read(args.candidate), args.local)))
