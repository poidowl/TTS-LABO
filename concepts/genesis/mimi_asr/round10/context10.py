"""Count short phone histories. No tokenization, word labels or prompt lookup.

Lower orders are the existing R6 conditional costs. A pause is always a reset.
For every longer history keep only transitions with observed counts; reconstruct
the interpolated probabilities and the longest-suffix automaton at load time.
"""

import argparse
import itertools
import os
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from rhythm import smooth, training_rows


@dataclass(frozen=True)
class Graph:
    cost: np.ndarray
    advance: np.ndarray
    last: np.ndarray


def check_inventory(labels, depth):
    if (
        not 2 <= len(labels) <= 40
        or len(set(labels)) != len(labels)
        or "_" not in labels
        or not isinstance(depth, (int, np.integer))
        or not 2 <= depth <= 8
    ):
        raise ValueError("invalid phone alphabet or context length")


def scan(rows, labels, depth):
    """One integer suffix per training transition. Leading silence is implicit."""
    check_inventory(labels, depth)
    ids = {s: i for i, s in enumerate(labels)}
    m = len(labels)
    radix = m + 1
    mod = radix**depth
    start = ids["_"] + 1
    suffix = []
    following = []
    for row in rows:
        h = start
        for s, _, _ in row:
            if s not in ids:
                raise ValueError("training phone outside alphabet")
            q = ids[s]
            suffix.append(h)
            following.append(q)
            h = start if q + 1 == start else (h * radix + q + 1) % mod
    return np.array(suffix, np.int64), np.array(following, np.int64)


def aggregate(h, y, m, depth, minimum, distinct):
    """Keep a suffix only if it has at least minimum following observations.

    With distinct=True, below the top order count distinct left continuations
    of each (history, next phone). Filtering always uses the raw counts.
    """
    if not isinstance(minimum, (int, np.integer)) or minimum < 1:
        raise ValueError("minimum count must be positive")
    radix = m + 1
    for d in range(3, depth + 1):
        mod = radix**d
        use = h >= mod // radix
        if not use.any():
            return
        raw = h[use]
        target = y[use]
        codes = (raw % mod) * m + target
        keys, count = np.unique(codes, return_counts=True)
        ctx = keys // m
        first = np.r_[0, 1 + np.flatnonzero(ctx[1:] != ctx[:-1])]
        support = np.add.reduceat(count, first)
        select = support >= minimum
        if not select.any():
            return
        if distinct and d < depth:
            full = np.unique((raw % (radix * mod)) * m + target)
            reduced, count = np.unique(full % (mod * m), return_counts=True)
            if not np.array_equal(keys, reduced):
                raise ValueError("continuation mismatch")
        repeated = np.repeat(select, np.diff(np.r_[first, len(ctx)]))
        yield keys[repeated], count[repeated]


def fit(rows, labels, depth=6, minimum=3, distinct=False):
    h, y = scan(rows, labels, depth)
    blocks = list(aggregate(h, y, len(labels), depth, minimum, distinct))
    return {
        "labels": np.asarray(labels),
        "depth": depth,
        "minimum": minimum,
        "distinct": distinct,
        "keys": np.concatenate([np.empty(0, np.int64)] + [a for a, _ in blocks]),
        "count": np.concatenate([np.empty(0, np.int64)] + [c for _, c in blocks]),
    }


def base_contexts(m, p):
    # State zero represents silence. All histories not ending in a pause
    # have an ordinary R6 two-symbol suffix (perhaps beginning with silence).
    return np.array(
        [p + 1]
        + [(a + 1) * (m + 1) + b + 1 for a in range(m) for b in range(m) if b != p],
        np.int64,
    )


def build(base, pack, discount=0.85):
    """Each emitted phone advances to the longest retained suffix in one lookup."""
    labels = list(pack["labels"])
    depth = int(pack["depth"])
    check_inventory(labels, depth)
    p = labels.index("_")
    m = len(labels)
    radix = m + 1
    keys = pack["keys"]
    count = pack["count"]
    if (
        base.shape != (m, m, m)
        or not np.isfinite(base).all()
        or not np.isfinite(discount)
        or not 0 < discount <= 2
        or keys.ndim != 1
        or count.shape != keys.shape
        or keys.dtype != np.int64
        or count.dtype != np.int64
        or (np.diff(keys) <= 0).any()
        or (count < 1).any()
        or len(keys) > 1000000
        or (keys < radix**2 * m).any()
        or (keys >= radix**depth * m).any()
    ):
        raise ValueError("invalid transition table")
    seed = base_contexts(m, p)
    extra, lookup = np.unique(keys // m, return_inverse=True)
    codes = np.r_[seed, extra]
    if len(codes) > 300000:
        raise ValueError("too many states")
    last = (codes % radix - 1).astype("i")
    if (last < 0).any() or (last[1:] == p).any():
        raise ValueError("invalid state or pause suffix")
    n = len(codes)
    # Every key uses digits 1..m. Seed is sorted, then keys by numeric size.
    perm = np.argsort(codes)
    ordered = codes[perm]

    def locate(q):
        a = np.searchsorted(ordered, q).clip(0, n - 1)
        return q == ordered[a], perm[a]

    fail = np.zeros(n, dtype="i")
    nexts = np.zeros((n, m), dtype="i")
    prob = np.empty((n, m))
    prob[0] = np.exp(-base[p, p])
    prob[0, p] = 1.0
    prob[1 : len(seed)] = np.exp(-base[seed[1:] // radix - 1, last[1 : len(seed)]])
    freq = np.zeros((len(extra), m))
    freq[lookup, keys % m] = count
    offsets = [
        len(seed),
        *[int(np.searchsorted(ordered, radix**j)) for j in range(3, depth + 1)],
    ]
    # All suffixes of higher-order contexts must exist. Back off to the
    # previous state after discarding the oldest phone and discount counts.
    for d, (a, b) in enumerate(itertools.pairwise(offsets), 3):
        present, link = locate(codes[a:b] % (radix ** (d - 1)))
        prefix, _ = locate(codes[a:b] // radix)
        if not present.all() or not prefix.all():
            raise ValueError("incomplete context family")
        fail[a:b] = link
        prob[a:b] = smooth(freq[a - len(seed) : b - len(seed)], prob[link], discount)
    # At each depth an unavailable advance is the advance from its suffix.
    # A length-two state backs off to the state whose first phone is pause.
    if not np.allclose(base[:, p, :], base[p, p]):
        raise ValueError("inconsistent silence reset")
    for s in range(m):
        if s == p:
            continue
        found, dest = locate(codes * radix + s + 1)
        nexts[found, s] = dest[found]
        q = np.arange(1, len(seed))
        nexts[q, s] = np.where(
            found[q], nexts[q, s], locate((last[q] + 1) * radix + s + 1)[1]
        )
        for a, b in itertools.pairwise(offsets):
            nexts[a:b, s] = np.where(found[a:b], nexts[a:b, s], nexts[fail[a:b], s])
        if (last[nexts[:, s]] != s).any():
            raise ValueError("advance lost emitted phone")
    if not np.isfinite(prob).all() or (prob <= 0).any():
        raise ValueError("unusable context probabilities")
    return Graph(-np.log(prob), nexts, last)


def train(work, extra, dest, depth, minimum, distinct):
    with np.load(work / "r6/rhythm.npz", allow_pickle=False) as seed:
        names = seed["labels"].tolist()
        base = seed["lm"]
    a, b = training_rows(extra, names)
    pack = fit(a + b, names, depth, minimum, distinct)
    graph = build(base, pack)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with dest.open("xb") as f:
        np.savez_compressed(f, **pack)
    print(
        len(a) + len(b),
        "recordings",
        len(graph.last),
        "states",
        len(pack["keys"]),
        "transitions",
    )


if __name__ == "__main__":
    os.umask(0o077)
    arg = argparse.ArgumentParser(description=__doc__)
    arg.add_argument("work", type=Path)
    arg.add_argument("extra", type=Path)
    arg.add_argument("dest", type=Path)
    arg.add_argument("--depth", type=int, default=6)
    arg.add_argument("--minimum", type=int, default=3)
    arg.add_argument("--distinct", action="store_true")
    args = arg.parse_args()
    train(args.work, args.extra, args.dest, args.depth, args.minimum, args.distinct)
