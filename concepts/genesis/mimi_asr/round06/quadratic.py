"""Phone and phase scores from explicit products of the R4 Fisher coordinates.

Multinomial log-linear regression. No hidden units. Each coefficient describes
a constant, one measured coordinate or a named pair of coordinates.
"""

import argparse
import os
from pathlib import Path

import numpy as np
from scipy.special import softmax

WIDTH = 36
CLIP = 4.0
BATCH = 2048
EPOCHS = 10


def terms(a, d=WIDTH):
    """3, then 54 measurements, then 666 scaled upper-triangle products."""
    if a.ndim != 2 or not 0 < d <= a.shape[1]:
        raise ValueError("invalid coordinate matrix")
    h = a.astype("f").clip(-CLIP, CLIP)
    v = h[:, :d]
    g = v[:, :, None] * v[:, None, :]
    p, q = np.triu_indices(d)
    return np.column_stack(
        [np.full(len(h), 3, dtype="f"), h, (g[:, p, q] - (p == q)) * 0.35]
    )


def fit(
    u,
    ys,
    k,
    d=WIDTH,
    epochs=EPOCHS,
    batch=BATCH,
    *,
    learning=0.006,
    penalty=0.00008,
    balancing=0.22,
):
    """Fit a convex conditional likelihood with an L2 penalty by mini-batch Adam."""
    n = len(u)
    if (
        len(ys) != n
        or n == 0
        or ys.ndim != 1
        or not np.issubdtype(ys.dtype, np.integer)
        or ys.min() < 0
        or ys.max() >= k
    ):
        raise ValueError("invalid training labels")
    pri = np.bincount(ys, minlength=k) / n
    if not pri.all():
        raise ValueError("empty state in training data")
    sample_w = pri.clip(0.001) ** -balancing
    sample_w /= pri @ sample_w
    logprior = np.log(pri * sample_w).astype("f")
    logprior -= np.logaddexp.reduce(logprior)
    dim = terms(u[:1], d).shape[1]
    weights = np.zeros((dim, k), dtype="f")
    first = weights.copy()
    second = weights.copy()
    rng = np.random.default_rng(8585)
    step = 0
    for ep in range(epochs):
        perm = rng.permutation(n)
        rate = learning * (0.12 + 0.88 * (1 + np.cos(np.pi * ep / epochs)) / 2)
        for start in range(0, n, batch):
            i = perm[start : start + batch]
            h = terms(u[i], d)
            z = ys[i]
            p = softmax(h @ weights + logprior, axis=1)
            p[np.arange(len(i)), z] -= 1
            p *= (sample_w[z] / len(i)).astype("f")[:, None]
            grad = h.T @ p
            grad[1:] += penalty * weights[1:]
            step += 1
            first *= 0.9
            first += 0.1 * grad
            second *= 0.997
            second += 0.003 * grad**2
            weights -= (
                np.float32(rate * np.sqrt(1 - 0.997**step) / (1 - 0.9**step))
                * first
                / (np.sqrt(second) + 1e-6)
            )
    return {"W": weights, "lp": logprior, "d": d}


def evidence(u, phase, phone):
    def score(p):
        blocks = (
            terms(u[i : i + 4096], int(p["d"])) @ p["W"] for i in range(0, len(u), 4096)
        )
        return -(np.concatenate(list(blocks)) + 0.8 * p["lp"])

    left = score(phase)
    right = score(phone)
    if left.shape[1] != right.shape[1] * 3:
        raise ValueError("expected three phases per phone")
    return 0.85 * (left.reshape(len(u), -1, 3) + right[:, :, None])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("frames", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument(
        "which", choices=["phase", "phone", "both"], nargs="?", default="both"
    )
    args = parser.parse_args()
    os.umask(0o077)
    args.out.mkdir(parents=True, exist_ok=True)
    y = np.load(args.frames / "y.npy", allow_pickle=False)
    u = np.load(args.frames / "u.npy", allow_pickle=False)
    for name, groups, classes in [("phase", y, 105), ("phone", y // 3, 35)]:
        if args.which in ("both", name):
            model = fit(u, groups, classes)
            with (args.out / (name + ".npz")).open("xb") as stream:
                np.savez(stream, **model)
            print(name, len(y), classes, flush=True)
