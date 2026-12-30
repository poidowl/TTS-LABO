"""Fit the extra 35-symbol observation on R4/R6 training frames only."""

import argparse
import hashlib
import os
from pathlib import Path

import context12
import numpy as np
import quadratic
from audit11 import training_paths
from core import states
from features import load
from rhythm import training_rows
from scipy.linalg import eigh
from short15 import DIM, ORDER, SAMPLE, SEED, channels, validate

# Digest of the training coordinates in source order before sampling.
SHA = "d454b1b61cded52dfdbd840be72c25175f5ea6bd620348bdb8e4c3ed6d6f771a"


def projection(x, y, k):
    mean = x.mean(0, dtype="d")
    std = x.std(0, dtype="d").clip(1e-6)
    z = (x - mean) / std
    counts = np.bincount(y, minlength=k)
    if len(counts) != k or counts.min() <= 0:
        raise ValueError("missing training symbol")
    centers = np.stack([z[y == i].mean(0) for i in range(k)])
    between = (centers.T * counts) @ centers / len(y)
    total = z.T @ z / len(y) + 0.012 * np.eye(x.shape[1])
    _, p = eigh(between, total)
    return mean, p[:, -DIM:][:, ::-1] / std[:, None]


def train(extra, out):
    labels = load(Path("large.npz"))["labels"].tolist()
    a, b = training_rows(extra, labels)
    rows = a + b
    y = np.concatenate(states(rows, labels))
    if len(rows) != 6741 or len(y) != 2827221:
        raise ValueError("unexpected R6 training set")
    ids = context12.selection(y, len(y), labels.index("_"), count=SAMPLE, seed=SEED)
    h = hashlib.sha256()
    off = 0
    sample = []
    for row, p in zip(rows, training_paths(extra), strict=True):
        n = row[-1][2]
        v = channels(load(p))[:n]
        if len(v) != n:
            raise ValueError("missing frames")
        h.update(v.tobytes())
        start, stop = np.searchsorted(ids, [off, off + n])
        sample.append(v[ids[start:stop] - off])
        off += n
    if off != len(y) or h.hexdigest() != SHA:
        raise ValueError("unexpected acoustic input")
    x = np.concatenate(sample)
    targets = y[ids] // 3
    m, s = projection(x, targets, len(labels))
    z = ((x - m) @ s).astype("f")
    model = quadratic.fit(z, targets, len(labels), d=ORDER, epochs=6)
    pack = {"m": m, "A": s, "labels": np.asarray(labels), **model}
    validate(pack, labels)
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("xb") as fp:
        np.savez(fp, **pack)
    print(len(labels), len(z), hashlib.sha256(out.read_bytes()).hexdigest())


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("extra", type=Path)
    ap.add_argument("out", type=Path)
    train(**vars(ap.parse_args()))
