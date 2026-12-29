"""Explicit tied phone states. Neighbor identities are hidden at inference.

A sound's first third can vary with its predecessor. The center and last
thirds can vary with its successor. Split only when supported at training,
and marginalize all variants back to the parent before sequence search.
"""

import numpy as np
import quadratic
from scipy.cluster.hierarchy import cut_tree, linkage

MIN_FRAMES = 200
MAX_VARIANTS = 3
GROUP_DIMS = 22
ORDER = 30
DIM = 55
EPOCHS = 6
SAMPLE = 1_100_000
SEED = 330


def groups(x, adjacent, phones, maximum=MAX_VARIANTS, minimum=MIN_FRAMES):
    """Cluster frequent neighbors by unweighted distances of acoustic means."""
    ids, counts = np.unique(adjacent, return_counts=True)
    if (
        x.ndim != 2
        or not len(x)
        or not np.isfinite(x).all()
        or adjacent.shape != (len(x),)
        or adjacent.dtype.kind not in "iu"
        or ids.min() < 0
        or ids.max() >= phones
        or minimum < 1
        or maximum < 1
    ):
        raise ValueError("invalid neighborhood")
    select = ids[counts >= minimum]
    mapping = np.zeros(phones, dtype="i")
    if len(select) < 2 or maximum == 1:
        return mapping
    centers = np.array([x[adjacent == v].mean(0) for v in select])
    # One centroid per neighbor. Rare cases use the group of the most
    # frequent neighbor; ties go to the lower label. Never add a new phone.
    tree = linkage(centers - x.mean(0), method="ward")
    which = cut_tree(tree, n_clusters=min(maximum, len(select))).ravel()
    mapping[:] = which[np.argmax(counts[counts >= minimum])]
    mapping[select] = which
    return mapping


def tied(x, y, before, after, names, split=True, minimum=MIN_FRAMES):
    """Return example -> variant, variant -> phase and the training rule table."""
    m = len(names)
    pause = names.index("_")
    if (
        not m
        or len(set(names)) != m
        or not len(y)
        or x.ndim != 2
        or len(x) != len(y)
        or x.shape[1] < GROUP_DIMS
        or not np.isfinite(x).all()
        or any(
            a.shape != (len(y),)
            or a.dtype.kind not in "iu"
            or a.min() < 0
            or a.max() >= stop
            for a, stop in [(y, 3 * m), (before, m), (after, m)]
        )
    ):
        raise ValueError("invalid training frames")
    near = np.where(y % 3 == 0, before, after)
    rule = np.zeros((m * 3, m), dtype="i")
    parents = []
    for phase in range(m * 3):
        ids = np.flatnonzero(y == phase)
        if not len(ids):
            raise ValueError("unobserved training state")
        if split and phase // 3 != pause:
            rule[phase] = groups(x[ids, :GROUP_DIMS], near[ids], m, minimum=minimum)
        count = int(rule[phase].max()) + 1
        rule[phase] += len(parents)
        parents.extend([phase] * count)
    return rule[y, near], np.asarray(parents, dtype="i"), rule


def selection(y, stop, pause, count=SAMPLE, seed=SEED):
    """Subsample without replacement. Do not sample the extra clips in a control."""
    if not 0 < count <= stop <= len(y):
        raise ValueError("not enough frames to compare equal budgets")
    w = np.where(y // 3 == pause, 0.2, 1.0)
    w[stop:] = 0.0
    return np.sort(
        np.random.default_rng(seed).choice(len(y), count, replace=False, p=w / w.sum())
    )


def fit(x, y, before, after, labels, split):
    variants, parent, rule = tied(x, y, before, after, labels, split)
    model = quadratic.fit(
        x, variants, len(parent), d=ORDER, epochs=EPOCHS, penalty=0.00007
    )
    return {
        "W": model["W"],
        "lp": model["lp"],
        "parent": parent,
        "rule": rule,
        "labels": np.asarray(labels),
    }


def validate(model, names):
    m = len(names)
    pa = model["parent"]
    rule = model["rule"]
    w, lp = model["W"], model["lp"]
    d = 1 + DIM + ORDER * (ORDER + 1) // 2
    if (
        list(model["labels"]) != list(names)
        or len(set(names)) != m
        or "_" not in names
        or pa.ndim != 1
        or pa.dtype.kind not in "iu"
        or not 3 * m <= len(pa) <= MAX_VARIANTS * 3 * m
        or pa.min() < 0
        or pa.max() >= m * 3
        or (pa[1:] < pa[:-1]).any()
        or rule.shape != (3 * m, m)
        or rule.dtype.kind not in "iu"
        or rule.min() < 0
        or rule.max() >= len(pa)
        or not (pa[rule] == np.arange(3 * m)[:, None]).all()
        or len(np.unique(rule)) != len(pa)
        or (np.bincount(pa.astype("i")) > MAX_VARIANTS).any()
        or w.shape != (d, len(pa))
        or lp.shape != (len(pa),)
        or not np.isfinite(w).all()
        or not np.isfinite(lp).all()
        or not np.isclose(np.logaddexp.reduce(lp), 0, atol=1e-4)
    ):
        raise ValueError("invalid tied state model")


def collapse(logits, prior, parent):
    """Integrate variants in probability space, then discount the parent prior.

    A constant shared by all phases of one frame cancels between paths, so
    the partition function of the softmax does not need to be subtracted.
    """
    start = np.r_[0, 1 + np.flatnonzero(parent[1:] != parent[:-1])]
    joint = np.logaddexp.reduceat(logits + prior, start, axis=1)
    marginal = np.logaddexp.reduceat(prior, start)
    return joint - 0.20 * marginal


def evidence(z, model):
    """Lower is better. No text, expected neighbors or moments from other audio."""
    if (
        z.ndim != 2
        or z.shape[1] != DIM
        or not 0 < len(z) <= 3000
        or not np.isfinite(z).all()
    ):
        raise ValueError("invalid acoustic coordinates")
    logits = quadratic.terms(z, ORDER) @ model["W"]
    a = collapse(logits, model["lp"], model["parent"])
    # R11 summed two terms at 0.85 each. One phase table takes their place.
    return -1.7 * a.reshape(len(z), -1, 3)
