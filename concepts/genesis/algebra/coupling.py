"""Test how much measured colour travels with pitch and level inside a phone."""

from collections import defaultdict

import numpy as np
from algebra import AP, ENV, LEVEL, VOWELS


def centres(e, d):
    a, b = e["lo"], e["hi"]
    i = np.arange(a, b)
    i = i[np.isfinite(d["pitch"][i])]
    if len(i) < 3:
        return None
    return np.array([np.median(d["pitch"][i]), np.median(d["db"][i])])


def learn_link(events, d):
    """Fixed effects for each vowel. Pooled, trust-weighted paired residuals.

    Neither pitch nor level is an intervention in the recording. This is a
    conditional description, not an anatomical or causal interpretation.
    """
    pools = defaultdict(list)
    for e in events:
        if e["symbol"] not in VOWELS:
            continue
        x = centres(e, d)
        if x is not None:
            pools[e["symbol"]].append((x, e))
    pairs = []
    stats = {}
    for s, items in pools.items():
        if len(items) < 4:
            continue
        X = np.array([x for x, _ in items])
        w = np.array([e["trust"] for _, e in items])
        xbar = np.average(X, axis=0, weights=w)
        X0 = X - xbar
        cov = X0.T @ (w[:, None] * X0)
        if np.min(np.diag(cov)) < 1.0e-8:
            continue
        stats[s] = dict(
            n=len(w),
            centre=xbar.tolist(),
            corr=float(cov[0, 1] / np.sqrt(cov[0, 0] * cov[1, 1])),
            slope=float(cov[0, 1] / cov[0, 0]),
            mass=float(w.sum()),
        )
        Y = np.array([np.mean(e["law"][2:5, :134], axis=0) for _, e in items])
        for x, y, v in zip(X0, Y - np.average(Y, axis=0, weights=w), w, strict=True):
            pairs.append((x, y, v))
    if len(pairs) < 8:
        return None
    x, y, w = (np.asarray(t) for t in zip(*pairs, strict=True))
    # No division by a tiny within-phone variance.
    cov = x.T @ (w[:, None] * x)
    beta = np.linalg.solve(cov + np.diag([2.0, 4.0]) * w.sum(), x.T @ (w[:, None] * y))
    return dict(
        by_phone=stats,
        slope=float(cov[0, 1] / cov[0, 0]),
        limits=np.quantile(x, [0.05, 0.95], axis=0).tolist(),
        beta=beta.tolist(),
    )


def apply_link(x, st, e, link):
    if not link or e["symbol"] not in link["by_phone"]:
        return False
    state = link["by_phone"][e["symbol"]]
    delta = [np.median(st), np.median(x[:, LEVEL])] - np.array(state["centre"])
    delta = np.clip(delta, *link["limits"])
    change = delta @ np.asarray(link["beta"])
    x[:, ENV] += change[ENV]
    x[:, AP] = np.clip(x[:, AP] + change[AP], 0, 1)
    return True
