"""Measure vowel contrasts in aligned KOE1 scores on a shared harmonic grid."""
import argparse
from itertools import combinations
import json
from pathlib import Path

import numpy as np

from guard import read
from prosody import pitch

VOWELS = 'aiueo'


def nuclei(events, duration):
    """Yield released vowels with contiguous length marks, in seconds."""
    current = None
    prev = 0.
    width = None
    for line in Path(events).read_text(encoding="utf-8").splitlines():
        f = line.split()
        if not f:
            continue
        if width is None:
            width = len(f)
        if len(f) != width or width not in (8, 10):
            raise ValueError("expected consistent eight or ten column events")
        start, release, end = map(float, f[:3])
        if not (prev <= start + 1e-9 and 0 <= start <= release <= end <= duration + .01):
            raise ValueError("unaligned event")
        kind, v, devoiced = f[3], f[5], f[6]
        if devoiced not in ('true', 'false'):
            raise ValueError("invalid devoicing flag")
        if (current and kind == 'Long' and current[0] == v and
                abs(start - prev) < 1e-6 and devoiced == 'false'):
            current = (v, current[1], end)
        else:
            if current:
                yield current
            current = None
            if kind == 'Cv' and devoiced == 'false' and v in VOWELS and len(v) == 1:
                current = (v, release, end)
        prev = end
    if current:
        yield current


def profile(rows):
    """Sample the 28 ERB knots at 320, 640, ... 4800 Hz. Remove frame level."""
    freq = 320. * np.arange(1, 16)
    k = 1. / .00437
    j = 27. * np.log((freq + k) / (70 + k)) / np.log((10800 + k) / (70 + k))
    i = j.astype(int)
    db = rows[:, 4:32].astype(float) * .5 - 95
    h = db[:, i] + (db[:, i+1] - db[:, i]) * (j - i)
    return h - 10 * np.log10((10 ** (h / 10)).sum(axis=1, keepdims=True))


def samples(before, after, events):
    n, a = before
    m, b = after
    if n != m or a.shape != b.shape:
        raise ValueError("duration changed")
    voiced = pitch(a) > 0
    if (not np.array_equal(a[:, :4], b[:, :4]) or
            not np.array_equal(a[:, 32:], b[:, 32:]) or
            not np.array_equal(a[~voiced], b[~voiced])):
        raise ValueError("only voiced spectral magnitudes may change")
    h = np.stack([profile(a), profile(b)])
    t = (np.arange(len(a)) + .5) / 100.
    for vowel, left, right in nuclei(events, n / 24000.):
        use = voiced & (t > left + .019) & (t < right - .018)
        if use.sum() >= 2:
            yield vowel, np.median(h[:, use], axis=1)


def collect(triples):
    data = {}
    for left, right, events in triples:
        for v, pair in samples(read(left), read(right), events):
            data.setdefault(v, []).append(pair)
    if not data:
        raise ValueError("no voiced vowel with two usable centres")
    return {v: np.stack(pairs) for v, pairs in data.items()}


def centres(data):
    return {v: np.median(group, axis=0) for v, group in data.items()}


def describe(data, calibration=None):
    points = centres(data)
    distances = {a + b: np.sqrt(np.mean((points[a] - points[b]) ** 2, axis=1)).tolist()
                 for a, b in combinations(VOWELS, 2) if a in points and b in points}
    result = dict(counts={v: len(group) for v, group in data.items()},
                  contrast_rms_db=distances)
    if calibration is not None:
        # Use separate centres before and after, and never fit them to this batch.
        if set(calibration) != set(VOWELS):
            raise ValueError("calibration needs all five vowels")
        targets = centres(calibration)
        c = np.stack([targets[v] for v in VOWELS])
        misses = np.zeros(2, int)
        for v, pair in data.items():
            near = np.mean((pair[:, None] - c) ** 2, axis=-1).argmin(axis=1)
            misses += np.sum(near != VOWELS.index(v), axis=0)
        result['nearest_centre_errors'] = misses.tolist()
    return result


def triples(paths):
    if not paths or len(paths) % 3:
        raise ValueError("expected groups of three paths")
    return zip(*[iter(paths)] * 3)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("paths", nargs='+', help="before.koe after.koe events.tsv, repeat as needed")
    parser.add_argument("--calibration", nargs='+', help="separate triples covering all five vowels")
    args = parser.parse_args()
    try:
        batch = collect(triples(args.paths))
        train = collect(triples(args.calibration)) if args.calibration else None
        print(json.dumps(describe(batch, train), indent=2))
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
