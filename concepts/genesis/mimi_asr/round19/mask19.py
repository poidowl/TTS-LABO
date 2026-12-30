"""Conditional two-choice experiment on original samples outside a labelled phone."""

import json
import sys
import wave
from collections import defaultdict
from pathlib import Path

import numpy as np

TRAIN = range(1, 839)
PANEL = range(839, 1095)
MS = 48
WIDTH = 20 * MS
OFFSETS = (0, 10)
DIRECT = "."


def wavpath(c, i):
    for end, k in [(582, "j1"), (710, "j2"), (774, "j3"), (838, "j4"), (1094, "fresh")]:
        if i <= end:
            return Path(c[k]) / f"BASIC5000_{i:04d}.wav"
    raise ValueError("unknown input")


def lab(path):
    result = []
    last = 0
    for line in path.with_suffix(".lab").read_text().splitlines():
        a, b, name = line.split()
        a, b = int(a) * 48 // 10000, int(b) * 48 // 10000
        if not last == a < b:
            raise ValueError("bad timing")
        last = b
        p = name.split("-")[1].split("+")[0]
        if p not in {"_", "pau", "sil", "sp"}:
            result.append((a, b, p.lower() if p in ("I", "U") else p))
    return result


def windows(x, a, b):
    """Every slice is wholly before a or at/after b. No filtering across edges."""
    if not 30 * MS <= a <= b <= len(x) - 30 * MS:
        raise ValueError("outside audio")
    return np.stack(
        [
            [
                x[a - gap * MS - WIDTH : a - gap * MS],
                x[b + gap * MS : b + gap * MS + WIDTH],
            ]
            for gap in OFFSETS
        ]
    )


def features(samples):
    x = samples.astype(float)
    x = x - x.mean(-1, keepdims=True)
    spec = np.abs(np.fft.rfft(x * np.hanning(WIDTH), axis=-1)) ** 2
    bounds = [2, 6, 10, 14, 19, 24, 30, 37, 45, 54, 64, 76, 90, 107, 128, 160, 200, 240]
    bands = np.log(1 + np.add.reduceat(spec, bounds, axis=-1)[..., :-1])
    return np.concatenate(
        (bands - bands.mean(-1, keepdims=True), bands.mean(-1, keepdims=True)), axis=-1
    )


def corpus(c, ids):
    # Metadata is used for pairing and masking, never a predictor.
    meta = []
    feat = []
    for i in ids:
        p = wavpath(c, i)
        labels = lab(p)
        with wave.open(str(p)) as f:
            if (f.getframerate(), f.getnchannels(), f.getsampwidth()) != (48000, 1, 2):
                raise ValueError("expected PCM16 mono 48k")
            x = np.frombuffer(f.readframes(f.getnframes()), "<i2")
        w = []
        for j in range(1, len(labels)):
            start, a, left = labels[j - 1]
            if a - start < 30 * MS or a != labels[j][0]:
                continue
            for gap in (0, 1):
                if j + gap >= len(labels):
                    continue
                b, r, right = labels[j + gap]
                if r - b < 30 * MS or (gap and (labels[j][1] != b or b - a >= 50 * MS)):
                    continue
                w.append(windows(x, a, b))
                meta.append((i, j, (left, right), labels[j][2] if gap else DIRECT))
        if w:
            feat.append(features(np.stack(w)))
    return meta, np.vstack(feat)


def groups(meta):
    g = defaultdict(list)
    for j, (_, _, pair, p) in enumerate(meta):
        g[pair, p].append(j)
    return g


def contrast(meta, x):
    # One direction per hidden phone. Each training comparison has identical flanks.
    g = groups(meta)
    d = defaultdict(list)
    for (pair, p), idx in g.items():
        neg = g.get((pair, DIRECT))
        if p != DIRECT and neg:
            d[p].append(x[idx] - x[neg].mean(0))
    out = {}
    for p, rows in d.items():
        y = np.vstack(rows)
        if len(y) < 10:
            continue
        mu = y.mean(0)
        z = y - mu
        cov = z.T @ z / len(z)
        out[p] = np.linalg.solve(
            cov + 0.2 * np.diag(np.diag(cov)) + 1e-6 * np.eye(len(mu)), mu
        )
    return out


def pairs(meta, training, eligible):
    # Include every eligible positive once. Controls are from other sentences.
    g = groups(meta)
    tr = groups(training)
    for i, (clip, j, pair, p) in enumerate(meta):
        if p not in eligible or (pair, p) not in tr or (pair, DIRECT) not in tr:
            continue
        controls = [k for k in g.get((pair, DIRECT), ()) if meta[k][0] != clip]
        if controls:
            yield i, controls


def summarize(a):
    return [len(a), round(float(np.mean(a)) * 100, 2)] if len(a) else [0, None]


def study(c, drops=None):
    train, z = corpus(c, TRAIN)
    test, x = corpus(c, PANEL)
    result = {}
    for gap, side, name in [
        (0, slice(None), "both"),
        (0, 0, "left"),
        (0, 1, "right"),
        (1, slice(None), "guard10"),
    ]:
        t = z[:, gap, side].reshape(len(z), -1)
        u = x[:, gap, side].reshape(len(x), -1)
        coef = contrast(train, t)
        out = defaultdict(list)
        for i, neg in pairs(test, train, coef):
            clip, j, _, phone = test[i]
            margin = (u[i] - u[neg]) @ coef[phone]
            hit = np.mean((margin > 0) + 0.5 * (margin == 0))
            for k in ["all", phone]:
                out[k].append(hit)
            if drops is not None and (clip, j) in drops:
                out["dropped"].append(hit)
                out["dropped_" + phone].append(hit)
        result[name] = {k: summarize(v) for k, v in sorted(out.items())}
    from identity19 import specific

    spans = {
        (i, j): b - a for i in PANEL for j, (a, b, p) in enumerate(lab(wavpath(c, i)))
    }
    from single19 import classify

    result["single"] = classify(train, z, test, x, drops or set())
    result["sameLength"] = specific(train, z, test, x, spans, drops or set())
    return result


if __name__ == "__main__":
    print(json.dumps(study(json.loads(Path(sys.argv[1]).read_text())), indent=2))
