"""Pair-specific acoustic evidence at a candidate boundary, in 10 ms bins.

Use a regularized Fisher projection of the joint trajectory. Each model
has one shared background, left / right marginals, and supported pairs.
Recognition never needs any training rows, labels at test time, or words.
"""

import argparse
import itertools
import os
from pathlib import Path

import numpy as np
from core import fastcost
from scipy.linalg import eigh

OFFSETS = (-4, -2, -1, 0, 1, 3)


def features(u, width):
    """Center is the break between t-1 and t. Clamp within one recording."""
    if u.ndim != 2 or not len(u) or not 0 < width <= u.shape[1]:
        raise ValueError("invalid Fisher frame matrix or width")
    p = np.arange(len(u) + 1)
    return np.column_stack([u[(p + s).clip(0, len(u) - 1), :width] for s in OFFSETS])


def collect(u, segments, labels, width):
    index = {s: i for i, s in enumerate(labels)}
    cursor = 0
    frames, left, right = [], [], []
    for row in segments:
        if (
            not row
            or row[0][1] != 0
            or any(t <= s for _, s, t in row)
            or any(a[2] != b[1] for a, b in itertools.pairwise(row))
        ):
            raise ValueError("expected contiguous nonempty training runs")
        n = row[-1][2]
        f = features(u[cursor : cursor + n], width)
        cursor += n
        if len(row) < 2:
            continue
        frames.append(f[[r[1] for r in row[1:]]])
        left.extend(index[s] for s, _, _ in row[:-1])
        right.extend(index[s] for s, _, _ in row[1:])
    if cursor != len(u) or not frames:
        raise ValueError("training frames and boundaries do not match")
    return np.vstack(frames).astype("d"), np.asarray(left), np.asarray(right)


def average(x, y, k):
    counts = np.bincount(y, minlength=k)
    sums = np.zeros((k, x.shape[1]))
    np.add.at(sums, y, x)
    return sums / counts.clip(1)[:, None], counts


def fisher(x, y, k, dim):
    x = x - x.mean(0)
    mu, w = average(x, y, k)
    total = x.T @ x
    total += 0.01 * np.diag(total.diagonal().clip(1e-7))
    between = (mu.T * w) @ mu
    _, p = eigh(between, total / len(x), check_finite=False)
    return p[:, -dim:][:, ::-1].copy()


def fit(u, segments, labels, width=14, dim=28):
    """Pool covariance toward the two marginal classes with 70 pseudo-observations."""
    if len(set(labels)) != len(labels) or "_" not in labels:
        raise ValueError("a unique inventory with a pause is required")
    x, lhs, rhs = collect(u, segments, labels, width)
    m = len(labels)
    if not 1 < dim <= x.shape[1] or not np.isfinite(x).all() or len(x) < 2:
        raise ValueError("invalid training data")
    y = lhs * m + rhs
    projection = fisher(x, y, m * m, dim)
    center = x.mean(0)
    z = (x - center) @ projection
    left, _ = average(z, lhs, m)
    right, _ = average(z, rhs, m)
    mu, n = average(z, y, m * m)
    order = np.argsort(y, kind="stable")
    block = np.searchsorted(y[order], np.arange(m * m + 1))
    background = np.cov(z.T)

    def stats(mask):
        xx = z[mask]
        return np.cov(xx.T) if len(xx) > 1 else background

    lc = np.stack([stats(lhs == i) for i in range(m)])
    rc = np.stack([stats(rhs == i) for i in range(m)])
    prior = ((lc[:, None] + rc[None, :]) * 0.5).reshape(-1, dim, dim)

    def cov(a):
        ids = order[block[a] : block[a + 1]]
        v = z[ids] - mu[a]
        return (v.T @ v + 70 * prior[a]) / (len(ids) + 70)

    good = np.flatnonzero(n >= 12)
    # Estimate scatter about the sample mean before shrinking the location.
    pairs = np.array([cov(a) for a in good]).reshape(-1, dim, dim)
    # Pair means borrow 8 observations from each marginal.
    mu = (
        n[:, None] * mu + 8 * (left[:, None, :] + right[None, :, :]).reshape(-1, dim)
    ) / (n[:, None] + 16)
    mat = np.concatenate([pairs, lc, rc, background[None]]) + 0.04 * np.eye(dim)
    means = np.concatenate([mu[good], left, right, np.zeros((1, dim))])
    return {
        "mean": means.astype("f"),
        "inv": np.linalg.inv(mat),
        "det": np.linalg.slogdet(mat)[1],
        "count": n,
        "good": good,
        "A": projection,
        "center": center,
        "width": width,
        "labels": np.array(labels),
    }


def evidence(u, model):
    """Negative-log contrast. No pair interaction below the support threshold.

    Both terms are zero at pauses. The endpoint rows are ignored by the
    decoder because all legal paths begin and end at a pause.
    """
    labels = model["labels"].tolist()
    m = len(labels)
    pause = labels.index("_")
    f = features(u, int(model["width"]))
    z = (f - model["center"]) @ model["A"]
    raw = fastcost(z, (model["mean"], model["inv"], model["det"]), nu=22)
    left = raw[:, -2 * m - 1 : -m - 1]
    right = raw[:, -m - 1 : -1]
    base = raw[:, -1]
    k = model["good"]
    interaction = np.zeros((len(z), m * m), np.float32)
    interaction[:, k] = (
        raw[:, : len(k)] - left[:, k // m] - right[:, k % m] + base[:, None]
    )
    interaction = interaction.reshape(-1, m, m)
    separate = left[:, :, None] + right[:, None, :] - 2 * base[:, None, None]
    for arr in (interaction, separate):
        arr[:, pause, :] = 0
        arr[:, :, pause] = 0
        np.clip(arr, -22, 22, out=arr)
    return interaction, separate


def train_file(frames, dest, width, dim):
    from sample_frames import training

    os.umask(0o077)
    with np.load("large.npz", allow_pickle=False) as seed:
        labels = seed["labels"].tolist()
    model = fit(np.load(frames, mmap_mode="r"), training(), labels, width, dim)
    with dest.open("xb") as fp:
        np.savez(fp, **model)
    print(
        "training boundaries",
        model["count"].sum(),
        "supported pairs",
        len(model["good"]),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("frames", type=Path)
    parser.add_argument("dest", type=Path)
    parser.add_argument("--width", type=int, default=14)
    parser.add_argument("--dim", type=int, default=28)
    args = parser.parse_args()
    train_file(args.frames, args.dest, args.width, args.dim)
