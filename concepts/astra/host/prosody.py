"""Compare the pitch contours of aligned MC scores using one shared event clock."""
import argparse
import json
from pathlib import Path

import numpy as np

from guard import read


def intervals(path, duration):
    start = None
    prev = 0.
    for line in Path(path).read_text(encoding='utf-8').splitlines():
        fields = line.split()
        if not fields:
            continue
        if len(fields) not in (8, 10):
            raise ValueError("expected eight or ten event fields")
        a, b, end = map(float, fields[:3])
        if not (prev <= a + 1e-9 and 0 <= a <= b <= end <= duration + .01):
            raise ValueError("unaligned event")
        if fields[3] == 'Pau':
            if start is not None:
                yield start, prev
                start = None
        elif start is None:
            start = a
        prev = end
    if start is not None:
        yield start, prev


def pitch(rows):
    f = (rows[:, 0].astype(float) + 256. * rows[:, 1]) / 32
    if np.any((f != 0) & ((f < 65) | (f > 650))):
        raise ValueError("invalid pitch")
    return f


def curves(before, after, spans):
    n, x = before
    m, y = after
    if n != m or x.shape != y.shape:
        raise ValueError("different score durations")
    a, b = pitch(x), pitch(y)
    if (not np.array_equal(a > 0, b > 0)
            or not np.array_equal(x[:, 2:4], y[:, 2:4])
            or not np.array_equal(x[:, 32:], y[:, 32:])
            or not np.array_equal(x[a == 0], y[b == 0])):
        raise ValueError("unvoiced rows, voiced state, attack, shimmer, phase or air changed")
    t = (np.arange(len(x)) + .5) / 100
    for start, end in spans:
        good = (a > 0) & (t >= start) & (t < end)
        if good.sum() < 12:
            continue
        u = np.linspace(start, end, 41)
        pair = np.stack([12 * np.log2(np.interp(u, t[good], f[good])) for f in (a, b)])
        yield pair - pair.mean(axis=1, keepdims=True)


def describe(m):
    # Fraction of squared motion accounted for by the cohort's mean curve.
    # A single non-flat clause gives a tautological 1, so omit it.
    power = np.mean(m**2)
    share = float(np.mean(m.mean(axis=0)**2) / power) if len(m) > 1 and power > 1e-12 else None
    return dict(clauses=len(m), common_share=share,
                median_span_semitones=float(np.median(np.ptp(m, axis=1))),
                falling_tails=int(np.count_nonzero(m[:, -1] - m[:, -9] < -.8)))


def compare(triples):
    pairs = []
    for left, right, events in triples:
        a, b = read(left), read(right)
        pairs.extend(curves(a, b, intervals(events, a[0] / 24000)))
    if not pairs:
        raise ValueError("no clause with at least 12 voiced frames")
    x = np.stack(pairs)
    return dict(before=describe(x[:, 0]), after=describe(x[:, 1]))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('paths', nargs='+', help="before.koe after.koe events.tsv, repeat as needed")
    args = parser.parse_args()
    if len(args.paths) % 3:
        parser.error("expected groups of three paths")
    try:
        report = compare(zip(*[iter(args.paths)] * 3))
    except (ValueError, OSError) as error:
        parser.error(str(error))
    print(json.dumps(report, indent=2))
