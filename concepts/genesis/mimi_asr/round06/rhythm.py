"""Estimate relative speaking rate from the first pass and smooth phonetic history."""

import argparse
import hashlib
import json
import os
from collections import defaultdict
from dataclasses import replace
from pathlib import Path

import numpy as np
from sample_frames import training


def fit_lengths(rows, labels):
    times = defaultdict(list)
    for row in rows:
        for s, a, b in row:
            if b <= a:
                raise ValueError("non-positive training duration")
            times[s].append(np.log(b - a))
    if set(times) != set(labels):
        raise ValueError("unobserved or unknown phone")
    mean = np.array([np.mean(times[s]) for s in labels])
    sd = np.array([np.std(times[s]) for s in labels]).clip(0.32, 0.75)
    return mean, sd


def tempo(runs, labels, mean):
    """Positive means longer phones. Ignore silence and cap each observation."""
    indices = np.array([labels.index(s) for s, a, b in runs if s != "_"], int)
    lengths = np.array([b - a for s, a, b in runs if s != "_"])
    if (lengths <= 0).any():
        raise ValueError("non-positive interval")
    return float(
        np.sum(np.clip(np.log(lengths) - mean[indices], -0.75, 0.75))
        / (len(lengths) + 4)
    )


def timed(seed, mean, sd, shift, strength):
    d = np.arange(1, len(seed.durations) + 1)[:, None]
    cost = 0.75 * ((np.log(d) - (mean + shift)) / sd) ** 2 * strength - 1
    cost[:2] = np.inf
    p = seed.labels.index("_")
    cost[:, p] = seed.durations[:, p]
    return replace(seed, durations=cost)


def smooth(tally, backoff, discount):
    """Absolute discount with mass returned even for counts below discount."""
    total = tally.sum(-1, keepdims=True)
    removed = np.minimum(discount, tally)
    val = tally - removed + removed.sum(-1, keepdims=True) * backoff
    return np.where(total > 0, val / val.sum(-1, keepdims=True).clip(1e-16), backoff)


def history(rows, labels, discount=1.6):
    """Use distinct left contexts at both lower orders. Reset after a pause."""
    m = len(labels)
    if not discount > 0 or len(set(labels)) != m or "_" not in labels:
        raise ValueError("invalid smoothing or phone inventory")
    index = {s: i for i, s in enumerate(labels)}
    big = np.zeros((m, m))
    tri = np.zeros((m, m, m))
    for row in rows:
        seq = [index[s] for s, _, _ in row]
        for i in range(1, len(seq)):
            big[seq[i - 1], seq[i]] += 1
            if i >= 2:
                tri[seq[i - 2], seq[i - 1], seq[i]] += 1
    unigram = (big > 0).sum(0) + 0.05
    two = smooth((tri > 0).sum(0), unigram / unigram.sum(), discount)
    three = smooth(tri, two, discount)
    p = index["_"]
    three[:, p] = two[p]
    return -np.log(three)


def training_rows(root, labels):
    base = training()
    summary = json.loads(Path(__file__).with_name("training_split.json").read_text())
    for key in ("phones", "references"):
        if (
            hashlib.sha256((root / (key + ".json")).read_bytes()).hexdigest()
            != summary[key + "_sha256"]
        ):
            raise ValueError("unexpected extension split")
    targets = json.loads((root / "phones.json").read_text())
    rows = json.loads((root / "alignment.json").read_text())
    if len(rows) != summary["clips"] or any(
        [s for s, _, _ in r if s != "_"] != targets[k]
        for r, k in zip(rows, sorted(targets), strict=True)
    ):
        raise ValueError("alignment does not match extension")
    return base, rows


def fit_extra(root):
    with np.load("large.npz", allow_pickle=False) as m:
        labels = m["labels"].tolist()
    base, rows = training_rows(root, labels)
    mean, sd = fit_lengths(base, labels)
    lm = history(base + rows, labels)
    return {"mean": mean, "sd": sd, "lm": lm, "labels": np.array(labels)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("extra", type=Path)
    parser.add_argument("dest", type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    params = fit_extra(args.extra)
    with args.dest.open("xb") as stream:
        np.savez(stream, **params)
