"""Test how vowel classification changes when the measured harmonics change."""
import argparse
import csv
from itertools import combinations
import json
from pathlib import Path

import numpy as np

VOWELS = 'aiueo'


def read(path):
    """Each TSV row is a group, vowel and two sets of H2..H6 relative to H1."""
    groups, labels, values = [], [], []
    with Path(path).open(encoding='utf-8', newline='') as f:
        for i, row in enumerate(csv.reader(f, delimiter='\t'), 1):
            if (len(row) != 12 or not row[0].strip() or len(row[1]) != 1
                    or row[1] not in VOWELS):
                raise ValueError(f"invalid row {i}")
            groups.append(row[0].strip())
            labels.append(VOWELS.index(row[1]))
            values.append([float(k) for k in row[2:]])
    x = np.array(values, dtype=float)
    if not groups or not np.isfinite(x).all():
        raise ValueError("expected finite paired vowel levels")
    return np.array(groups), np.array(labels), x.reshape(-1, 2, 5)


def evaluate(test, reference=None):
    """Fit separate centroids per condition. Keep repeated text in one fold."""
    t, label, obs = test
    groups, y, x = test if reference is None else reference
    if reference is not None and not set(t).isdisjoint(groups):
        raise ValueError("reference contains test groups")
    ao = (label == 0) | (label == 4)
    residual = np.empty((len(t), 5, 2, 5))
    for name in sorted(set(t)) if reference is None else [None]:
        train = groups != name if name is not None else np.ones(len(y), bool)
        use = t == name if name is not None else np.ones(len(t), bool)
        if len(np.unique(y[train])) != 5:
            raise ValueError("every training fold needs five vowels")
        means = np.stack([x[train & (y == k)].mean(axis=0) for k in range(5)])
        residual[use] = (obs[use, None] - means)**2

    scores = {}
    for size in range(1, 6):
        for keep in combinations(range(5), size):
            distance = residual[..., keep].sum(axis=-1)
            # Index order is a, i, u, e, o. Count ties to expose ambiguity.
            pred = distance.argmin(axis=1)
            ties = (distance == distance.min(axis=1, keepdims=True)).sum(axis=1) > 1
            misses = pred != label[:, None]
            key = ''.join(str(i + 2) for i in keep)
            scores[key] = dict(all=misses.sum(axis=0).tolist(),
                               ao=misses[ao].sum(axis=0).tolist(),
                               ties=ties.sum(axis=0).tolist())
    counts = {}
    for tag, want in [('with6', True), ('without6', False)]:
        delta = np.array([r['ao'][1] - r['ao'][0]
                          for key, r in scores.items() if ('6' in key) == want])
        counts[tag] = dict(fewer=int((delta < 0).sum()), same=int((delta == 0).sum()),
                           more=int((delta > 0).sum()))
    return dict(groups=len(set(t)), n=len(t), ao_n=int(ao.sum()), subsets=scores,
                counts=counts)


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('test', type=Path)
    p.add_argument('--reference', type=Path)
    args = p.parse_args()
    try:
        reference = read(args.reference) if args.reference else None
        print(json.dumps(evaluate(read(args.test), reference), indent=2))
    except (OSError, ValueError) as err:
        p.error(str(err))
