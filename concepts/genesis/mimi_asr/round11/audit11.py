"""Compare R4/R6 training alignments against the complete forced path sum.

The transcript constrains only training. Never pass the reference into a reader.
"""

import argparse
from pathlib import Path

import numpy as np
import warp9
from align11 import marginal
from core import states
from features import load
from listen9 import Reader9, difference, original
from listen10 import first_path
from mixtures import model_of
from rhythm import tempo, timed, training_rows


def training_paths(extra):
    before = Path("..") / "feat"
    return [
        root / f"{i}.npz"
        for root, count in (
            (before / "s480", 480),
            (before / "cvtrain", 600),
            (Path("more"), 2400),
            (extra / "features", 3261),
        )
        for i in range(count)
    ]


def realign(row, seed, params, trace, level, occupancy, left, right):
    """No old phone boundaries enter here, except the length of the labelled part."""
    n = row[-1][2]
    labels = list(seed.labels)
    ref = np.array([labels.index(s) for s, _, _ in row if s != "_"], dtype="i")
    pause = labels.index("_")
    shift = tempo(trace, labels, params["mean"]) - 0.13
    durations = timed(seed, params["mean"], params["sd"], shift * 0.85, 0.42).durations
    duration = -durations - 1.0
    duration[1] = duration[2] - 1.35
    duration[0] = duration[2] - 4.5

    # Use the same precision as the stored first-pass training observations.
    def cached(a):
        return np.asarray(a, dtype="e").astype("d")

    s = 0.66 * np.log(0.0015 + cached(occupancy[:n]))
    s[:, pause] += 0.36 * np.clip((-cached(level[:n]) - 28.0) / 9.0, -0.8, 1.0)
    a, b = (0.38 * np.log(0.0015 + cached(x[: n + 1])) for x in (left, right))
    if len(s) != n:
        raise ValueError("alignment longer than recording")
    return marginal(ref, pause, s, duration, a, b, 3.8)[1]


def compare(row, labels, prob):
    old = states([row], labels)[0]
    if prob.shape != (len(old), len(labels), 3):
        raise ValueError("wrong frame count or alphabet")
    idx = np.arange(len(old))
    weight = prob.sum(2)[idx, old // 3]
    return np.array([len(old), weight.sum(), np.sum(weight <= 0.5)])


def measure(reader, f, row):
    base = original(reader, f)
    r = warp9.choose(f, reader.large, reader.phone, reader.calibration)
    c = base.cost + 1.45 * difference(reader, f, base, r)
    _, _, _, margins, trace = first_path(base, c)
    return realign(
        row, model_of(reader.large), reader.params, trace, f["level"], *margins
    )


def run(work, extra):
    reader = Reader9(work)
    labels = reader.large["labels"].tolist()
    a, b = training_rows(extra, labels)
    total = np.zeros((3, 3))
    for i, (path, row) in enumerate(zip(training_paths(extra), a + b, strict=True)):
        mass = measure(reader, load(path), row)
        total[0 if i < 480 else 1 if i < 3480 else 2] += compare(row, labels, mass)
    for name, (n, weight, minority) in zip(
        ["s480", "cv3000", "cv3261"], total, strict=True
    ):
        print(name, int(n), round(weight / n, 5), round(minority / n, 5))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("work", type=Path)
    ap.add_argument("extra", type=Path)
    args = ap.parse_args()
    run(args.work, args.extra)
