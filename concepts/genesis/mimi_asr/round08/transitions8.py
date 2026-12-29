"""Conditional acoustic scores for adjacent phones from a 120 ms neighbourhood.

The regression is on explicit linear and pairwise products of Fisher coordinates.
Only training needs segmented recordings. No word or transcript lookup at inference.
"""

import argparse
import itertools
import os
from pathlib import Path

import numpy as np
import quadratic
from boundaries import fisher
from scipy.special import logsumexp, softmax

OFFSETS = (-6, -4, -2, -1, 0, 1, 3, 5)
WIDTH = 24
DIM = 42
MIN_COUNT = 36


def windows(u, width, positions=None):
    """Never reach past an utterance. The offset zero is the first right-hand frame."""
    if u.ndim != 2 or not len(u) or not 0 < width <= u.shape[1]:
        raise ValueError("invalid feature matrix")
    if positions is None:
        positions = np.arange(len(u) + 1)
    return np.column_stack(
        [u[(positions + j).clip(0, len(u) - 1), :width] for j in OFFSETS]
    )


def examples(u, rows, labels, width=WIDTH):
    ids = {s: i for i, s in enumerate(labels)}
    if len(ids) != len(labels) or "_" not in ids:
        raise ValueError("expected distinct phones and pause")
    start = 0
    frames, pairs = [], []
    for row in rows:
        if (
            not row
            or row[0][1] != 0
            or any(e <= t or s not in ids for s, t, e in row)
            or any(a[2] != b[1] for a, b in itertools.pairwise(row))
        ):
            raise ValueError("invalid training alignment")
        n = row[-1][2]
        positions = []
        for (left, _, t), (right, _, _) in itertools.pairwise(row):
            if left != "_" and right != "_":
                positions.append(t)
                pairs.append(ids[left] * len(ids) + ids[right])
        if positions:
            frames.append(windows(u[start : start + n], width, np.asarray(positions)))
        start += n
    if start != len(u) or not frames:
        raise ValueError("missing frames or no non-pause boundaries")
    return np.concatenate(frames), np.asarray(pairs)


def fit(u, rows, labels):
    z, pair = examples(u, rows, labels)
    count = np.bincount(pair, minlength=len(labels) ** 2)
    select = np.flatnonzero(count >= MIN_COUNT)
    if len(select) < 2 or not np.isfinite(z).all():
        raise ValueError("at least two supported pairs and finite frames required")
    keep = count[pair] >= MIN_COUNT
    mu = z.mean(0)
    basis = fisher(z.astype("d"), pair, len(count), DIM)
    x = ((z - mu) @ basis).astype("f")
    y = np.searchsorted(select, pair[keep])
    model = quadratic.fit(
        x[keep],
        y,
        len(select),
        d=DIM,
        epochs=14,
        batch=1024,
        learning=0.009,
        penalty=0.000075,
        balancing=0.17,
    )
    return dict(
        model,
        labels=np.asarray(labels),
        off=OFFSETS,
        width=WIDTH,
        mu=mu,
        A=basis,
        count=count,
        select=select,
    )


def validate(pack, labels):
    n = len(labels)
    select = pack["select"]
    d = WIDTH * len(OFFSETS)
    if (
        list(pack["labels"]) != list(labels)
        or len(set(labels)) != n
        or "_" not in labels
        or int(pack["width"]) != WIDTH
        or int(pack["d"]) != DIM
        or not np.array_equal(pack["off"], OFFSETS)
        or pack["A"].shape != (d, DIM)
        or pack["mu"].shape != (d,)
        or pack["count"].shape != (n * n,)
        or np.any(pack["count"] < 0)
        or not np.issubdtype(select.dtype, np.integer)
        or len(select) < 2
        or not np.array_equal(select, np.flatnonzero(pack["count"] >= MIN_COUNT))
        or pack["W"].shape != (1 + DIM + DIM * (DIM + 1) // 2, len(select))
        or pack["lp"].shape != (len(select),)
        or not all(np.isfinite(pack[k]).all() for k in ("A", "mu", "W", "lp", "count"))
        or not np.isclose(np.exp(pack["lp"]).sum(), 1.0)
    ):
        raise ValueError("incompatible transition table")
    pause = list(labels).index("_")
    if np.any(select // n == pause) or np.any(select % n == pause):
        raise ValueError("pause transitions unsupported")


def contrasts(logits, logprior, select, n, pause):
    """Subtract training prior. Back off to marginals for unseen pairs.

    Lower scores are better. A missing marginal has zero cost. The interaction
    is log evidence of a pair beyond the sum of its two marginal log scores.
    """
    left, right = np.divmod(select, n)
    y = softmax(logits, axis=1)
    prior = np.exp(logprior)
    basis = np.eye(n, dtype="f")

    def marginal(ids):
        h = basis[ids]
        return -np.log((y @ h).clip(1e-16)) + np.log((prior @ h).clip(1e-16))[None, :]

    l, r = marginal(left), marginal(right)
    joint = -(logits - logsumexp(logits, axis=1, keepdims=True) - logprior)
    both = l[:, :, None] + r[:, None, :]
    pair = np.zeros_like(both)
    pair[:, left, right] = joint - l[:, left] - r[:, right]
    for a in (both, pair):
        a[:, pause, :] = 0
        a[:, :, pause] = 0
        np.clip(a, -14, 14, out=a)
    return pair, both


def evidence(u, pack):
    z = ((windows(u, WIDTH) - pack["mu"]) @ pack["A"]).astype("f")
    logits = (
        np.concatenate(
            [
                quadratic.terms(z[i : i + 1024], DIM) @ pack["W"]
                for i in range(0, len(z), 1024)
            ]
        )
        + pack["lp"]
    )
    labels = list(pack["labels"])
    return contrasts(logits, pack["lp"], pack["select"], len(labels), labels.index("_"))


def train(base, extra, out):
    from rhythm import training_rows

    with np.load("large.npz", allow_pickle=False) as pack:
        labels = pack["labels"].tolist()
        n = pack["A"].shape[1]
    old, new = training_rows(extra, labels)
    a = np.load(base / "u.npy", mmap_mode="r", allow_pickle=False)
    b = np.memmap(extra / "u.f32", mode="r", dtype="f").reshape(-1, n)
    if len(new) != 3261 or any(
        len(v) != sum(r[-1][2] for r in rows) for v, rows in ((a, old), (b, new))
    ):
        raise ValueError("inconsistent training subsets")
    model = fit(np.concatenate((a, b)), old + new, labels)
    validate(model, labels)
    out.mkdir(parents=True, exist_ok=True)
    with (out / "pairs.npz").open("xb") as fp:
        np.savez(fp, **model)
    counts = model["count"]
    print(
        int(counts.sum()),
        "boundaries,",
        len(model["select"]),
        "pairs cover",
        int(counts[model["select"]].sum()),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for k in ("base", "extra", "out"):
        parser.add_argument(k, type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    train(args.base, args.extra, args.out)
