"""Local effective dimension in generated audio. Requires Python 3 and NumPy."""
import sys
from pathlib import Path

import numpy as np


SR = 48000
ROOT = Path(sys.argv[1])


def load(name):
    return np.fromfile(ROOT / (name + ".f32"), "<f4").astype(float)


def meta(name):
    k = np.fromfile(ROOT / (name + ".koe"), "u1")[16:].reshape(-1, 52)
    return k[:, 0].astype(float) / 32 + k[:, 1].astype(float) * 8, k


def reference_centers(f, k, length):
    # Original V11 adds 85 ms within an existing gap and extends the ending.
    # Sample the first half of the original row. Ignore the added tail.
    voiced = f > 60
    active = np.flatnonzero(voiced | (k[:, 40:].max(1) > 74))
    h = np.full(len(f), 480)
    last = np.flatnonzero(voiced)[-1]
    if last > 0:
        for i in range(max(0, last - 16), last + 1):
            h[i] = round(480 * (1 + .14 * ((i - last + 16) / 16) ** 2))
    centers = h // 2
    for i, j in zip(active, active[1:]):
        if j - i > 14:
            h[(i + j) // 2] += 4080
    assert h.sum() + 8640 == length
    return np.r_[0, h.cumsum()[:-1]] + centers


def vectors(x, centers):
    k = 1 / .00437
    edges = np.geomspace(70 + k, 10800 + k, 29) - k
    n = 2400
    w = np.lib.stride_tricks.sliding_window_view(np.pad(x, n // 2), n)[centers]
    f = np.fft.rfftfreq(n, 1 / SR)
    p = abs(np.fft.rfft(w * np.hanning(n))) ** 2
    return np.sqrt(np.column_stack([
        p[:, (f >= lo) & (f < hi)].sum(1) for lo, hi in zip(edges, edges[1:])
    ]))


def dimension(x):
    v = x / np.maximum(1e-24, np.linalg.norm(x, axis=1, keepdims=True))
    w = np.lib.stride_tricks.sliding_window_view(np.diff(v, axis=0), 12, axis=0)
    w = w - w.mean(2, keepdims=True)
    g = w.transpose(0, 2, 1) @ w
    return np.trace(g, axis1=1, axis2=2) ** 2 / np.maximum(1e-24, np.square(g).sum((1, 2)))


def measure(name):
    f, k = meta(name)
    assert np.array_equal(f, meta(name + "-compiled")[0])
    ref = load(name + "ref")
    t = np.arange(len(f)) * 480 + 240
    h = reference_centers(f, k, len(ref)) if name[-1] == "b" else t
    y = vectors(ref, h)
    u = dimension(y)
    norm = np.linalg.norm(y, axis=1)
    mask = np.lib.stride_tricks.sliding_window_view(
        (f > 60) & (norm > .01 * norm.max()), 13
    ).all(1)
    if mask.sum() < 10:
        print(name, "insufficient full windows", mask.sum())
        return None
    values = []
    for mode in ["direct", "compiled"]:
        x = load(name + mode)
        assert len(x) == len(f) * 480
        d = dimension(vectors(x, t))
        values.extend([np.mean(abs(u[mask] - d[mask])), np.corrcoef(u[mask], d[mask])[0, 1]])
    assert np.isfinite(values).all()
    print(name, mask.sum(), np.round(values, 5))
    return values


print("full windows, direct MAE and r, compiled MAE and r")
for v in "ab":
    rows = [measure(str(i) + v) for i in range(10)]
    z = np.array([r for r in rows if r is not None])
    print(v, "lines", len(z), "medians", np.median(z, 0).round(5),
          "lower MAE", (z[:, 0] > z[:, 2]).sum(), "higher r", (z[:, 1] < z[:, 3]).sum())
