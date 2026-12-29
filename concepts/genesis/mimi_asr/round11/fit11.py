"""Fit a shared discriminant window and two explicit quadratic score tables."""

import argparse
import os
from pathlib import Path

import numpy as np
import quadratic
import warp9
from audit11 import training_paths
from core import states
from features import load
from rhythm import training_rows
from scipy.linalg import eigh
from window11 import DIM, OFFSETS, ORDER, channels, check, window

BLOCK = 4096
SEED = 333
BASIS_FRAMES = 120000
TRAIN_FRAMES = 1100000


def neighbors(rows, names):
    pause = names.index("_")
    idx = {s: i for i, s in enumerate(names)}
    before, after = [], []
    for row in rows:
        labels = np.array([idx[s] for s, _, _ in row])
        duration = np.array([b - a for _, a, b in row])
        if (
            not len(row)
            or (duration <= 0).any()
            or any(
                a != prev
                for (_, a, _), prev in zip(
                    row, [0] + [b for _, _, b in row[:-1]], strict=True
                )
            )
        ):
            raise ValueError("missing or discontinuous training interval")
        before.append(np.repeat(np.r_[pause, labels[:-1]], duration))
        after.append(np.repeat(np.r_[labels[1:], pause], duration))
    return np.concatenate(before).astype("i"), np.concatenate(after).astype("i")


def scatter(x, labels):
    """Between-class sum for centered rows, skipping absent classes."""
    order = np.argsort(labels, kind="stable")
    z = labels[order]
    starts = np.r_[0, 1 + np.flatnonzero(z[1:] != z[:-1])]
    sums = np.add.reduceat(x[order], starts, axis=0, dtype="d")
    counts = np.diff(np.r_[starts, len(z)])
    return (sums.T / counts) @ sums


def projection(x, y, before, after, classes):
    center = x.mean(0)
    x -= center
    total = x.T @ x
    total += 0.025 * np.diag(np.diag(total).clip(min=1.0))
    first = before * classes + y
    last = after * classes + y
    between = scatter(x, y) + 0.20 * (scatter(x, first) + scatter(x, last))
    _, vec = eigh(between, total)
    A = vec[:, ::-1][:, :DIM].copy() * np.sqrt(len(x))
    # Fix eigenvector signs for repeatability.
    A *= np.where(A[np.argmax(abs(A), 0), np.arange(DIM)] < 0.0, -1.0, 1.0)
    return center.astype("f"), A.astype("f")


def fit(x, rows, labels):
    ends = np.r_[0, np.cumsum([row[-1][2] for row in rows])]
    before, after = neighbors(rows, labels)
    ys = np.concatenate(states(rows, labels))
    if len(x) != ends[-1] or not np.isfinite(x).all():
        raise ValueError("invalid training data")
    rng = np.random.default_rng(SEED)
    w = np.where(ys // 3 == labels.index("_"), 0.20, 1.0)

    def choose(n):
        return np.sort(rng.choice(len(x), min(n, len(x)), replace=False, p=w / w.sum()))

    ids = choose(BASIS_FRAMES)
    center, A = projection(
        window(x, ends, ids).astype("d"),
        ys[ids],
        before[ids],
        after[ids],
        len(labels) * 3,
    )
    sel = choose(TRAIN_FRAMES)
    z = np.empty((len(sel), DIM), "f")
    for i in range(0, len(sel), BLOCK):
        s = slice(i, i + BLOCK)
        z[s] = (window(x, ends, sel[s]) - center) @ A

    def classifier(stages):
        return quadratic.fit(
            z,
            ys[sel] // (3 // stages),
            len(labels) * stages,
            d=ORDER,
            epochs=7,
            learning=0.006,
            penalty=0.00007,
        )

    phone = classifier(1)
    phase = classifier(3)
    return {
        "center": center,
        "A": A,
        "offsets": OFFSETS,
        "labels": np.asarray(labels),
        "phone": phone["W"],
        "phase": phase["W"],
        "p_prior": phone["lp"],
        "s_prior": phase["lp"],
    }


def extract(rows, work, extra, large):
    """Store only training coordinates in memory. All timings in 10 ms frames."""
    phone = load(work / "r6/phone.npz")
    calibration = load(work / "r9/warp.npz")
    x = np.empty((sum(r[-1][2] for r in rows), 84), dtype="f")
    offset = 0
    for i, (row, path) in enumerate(zip(rows, training_paths(extra), strict=True)):
        f = load(path)
        rate = warp9.choose(f, large, phone, calibration)
        y = channels(warp9.remap(f, rate), large)
        n = row[-1][2]
        if n > len(y):
            raise ValueError("missing training frames")
        x[offset : offset + n] = y[:n]
        offset += n
        if (i + 1) % 512 == 0:
            print(i + 1, "training clips", flush=True)
    return x


def train(work, extra, out):
    large = load("large.npz")
    labels = large["labels"].tolist()
    a, b = training_rows(extra, labels)
    rows = a + b
    u = extract(rows, work, extra, large)
    out.mkdir(parents=True, exist_ok=True)
    for use_rank, name in [(True, "window"), (False, "without_rank")]:
        # Remove the five explicit VANE channels before learning the projection.
        x = u if use_rank else np.delete(u, np.s_[63:68], axis=1)
        model = fit(x, rows, labels)
        check(model, labels, use_rank)
        with (out / (name + ".npz")).open("xb") as f:
            np.savez(f, **model)
        print(name, "done", flush=True)


if __name__ == "__main__":
    os.umask(0o077)
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("work", "extra", "out"):
        p.add_argument(key, type=Path)
    train(**vars(p.parse_args()))
