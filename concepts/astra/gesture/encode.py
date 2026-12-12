import struct
import sys
from pathlib import Path

import numpy as np
from extract import extract
from scipy.ndimage import (
    binary_closing,
    binary_opening,
    median_filter,
)
from scipy.ndimage import gaussian_filter1d as smooth

X = extract(sys.argv[1])
n = len(X)
if not 0 < n <= 12000:
    raise ValueError("A005: duration must be 0.01–120 seconds")
lev, hz, ap = X[:, :3].T
L = smooth(lev, 0.85)
E = smooth(X[:, 3:], 1.15, axis=0)
e = E - E[:, 0, None]
peak = np.percentile(L, 98)
v = (L > peak - 32) & (ap < 0.32) & (hz > 95) & (hz < 600)
hz = np.where(hz < 160, hz * 2, hz)
v = binary_opening(binary_closing(v, np.ones(3)), np.ones(3))
if not v.any():
    raise ValueError("A005 needs voiced frames")
F = np.interp(np.arange(n), np.where(v)[0], hz[v])
F = smooth(median_filter(F, 3), 0.62)
# Articulation from relative low harmonic energy and position of mid/high resonance
opening = np.clip((np.max(e[:, 1:4], axis=1) + 20) / 16, 0, 1)
front = e[:, 7:10].max(1) - e[:, 3:6].max(1) > -6
labels = np.where(
    front,
    np.where(opening > 0.49, 3, 1),
    np.where(opening > 0.68, 0, np.where(e[:, 3] > e[:, 5] + 6, 4, 2)),
)
labels[(e[:, 3:10].max(1) < -36) & (~front) & (opening < 0.4)] = 5
labels = median_filter(labels, 5)
noisy = (L > peak - 32) & (~v) & (e[:, 3:].max(1) > -17)
noisy = binary_opening(binary_closing(noisy, np.ones(3)), np.ones(3)) & (~v)
k = np.where(v, 2, np.where(noisy, 4, 0))


# Separate longer aspirated sounds from short friction/bursts.
def runs(z):
    ix = np.r_[0, 1 + np.where(np.diff(z) != 0)[0], len(z)]
    return list(zip(ix[:-1], ix[1:]))


for a, b in runs(k):
    if k[a] != 4:
        continue
    if b - a >= 13 and L[a:b].mean() < peak - 19:
        k[a:b] = 7
    elif b - a < 5:
        k[a:b] = 5
    elif np.mean(e[a:b, 10:].max(1) - e[a:b, 3:9].max(1)) < -3:
        k[a:b] = 6
# Invert the decoder's phrase contour and automatic spread compression.
arc = np.zeros(n)
release = np.zeros(n)
inside = []
for a, b in runs(k != 0):
    if not k[a]:
        continue
    t = np.arange(b - a) / 100
    l = (b - a) / 100
    arc[a:b] = (
        1.57 * np.clip(l / 2 - t, -0.9, 0.9)
        + 0.55 * np.sin(2 * np.pi * t * 1.8)
        + 2.45 * np.cos(2 * np.pi * t / l)
        + 1.55 * np.sin(2 * np.pi * t / l)
    )
    release[a:b] = -50 * np.exp(-np.arange(b - a)[::-1] / 8.6) - 15 * np.exp(
        -np.arange(b - a) / 6
    )
    if b - a > 13:
        inside.extend(F[a + 5 : b - 8][v[a + 5 : b - 8]])
mid = np.median(inside) if inside else np.median(F[v])
width = (
    12 * np.log2(np.percentile(inside, 90) / np.percentile(inside, 10))
    if len(inside) > 40
    else 0
)
scale = 0.72 if width > 6.48 else 1
cmd = np.clip(mid * (F / mid) ** (1 / scale) / 1.05 * 2 ** (-arc / 12), 165, 490)
header = b"KOE1" + bytes([5, 160, 48, 144, 9, 5, 25])
events = []


def add(a, b):
    kind = k[a]
    d = b - a
    jet = 0
    effort = 0
    gain = -24
    u = w = 0
    pitch = []
    if kind == 2:
        u = int(labels[a])
        w = int(labels[b - 1])
        effort = round(
            np.clip(
                46 + 39 * np.mean(opening[a:b]) + 0.55 * (L[a:b].mean() - peak), 18, 91
            )
        )
        gain = np.clip(np.mean(L[a:b] - release[a:b]) - peak + 1, -24, 5)
        pitch = [round(32 * cmd[i]) for i in sorted(set([a, a + (d - 1) // 2, b - 1]))]
    elif kind:
        j = np.argmax(np.mean(E[a:b, 3:], axis=0)) + 3
        jet = (
            6
            if kind in [6, 7]
            else (
                1 if j >= 11 else 2 if j >= 9 else 4 if j >= 7 else 3 if j >= 5 else 5
            )
        )
        gain = np.clip(L[a:b].max() - peak + 11, -6, 1)
    payload = struct.pack(
        "<5BH2B" + "H" * len(pitch),
        kind,
        u,
        w,
        jet,
        round(4 * (gain + 24)),
        d,
        int(kind == 2),
        effort,
        *pitch,
    )
    events.append((a, b, payload))


for a, b in runs(k):
    if k[a] != 2:
        add(a, b)
        continue
    i = a
    while i < b:
        j = min(i + 11, b)
        for r in range(i + 3, j):
            if (
                labels[r] != labels[i]
                or abs(L[r] - L[i]) > 6
                or abs(12 * np.log2(F[r] / F[i])) > 3
            ):
                j = r
                break
        if b - j < 3:
            j = b
        add(i, j)
        i = j
out = Path(sys.argv[2])


def save(name, events):
    name.write_bytes(header + b"".join(z for a, b, z in events))


save(out, events)
