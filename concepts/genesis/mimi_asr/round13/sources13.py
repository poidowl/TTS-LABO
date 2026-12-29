"""Trace support for 3..6 identical vowels back to independent training rows.

Read the private labels only. No examples, identities or waveforms in the output.
One row can vote more than once for the same conditional transition.
"""

import argparse
from pathlib import Path

import context10
import history11
import numpy as np
from rhythm import training_rows
from stats5 import write_csv


def training(root, work, extra, cv):
    with np.load(work / "r6/rhythm.npz", allow_pickle=False) as fp:
        labels = fp["labels"].tolist()
    aa, bb = training_rows(extra, labels)
    seqs = history11.transcripts(root, work, extra, cv, labels)
    old = aa + bb
    if len(old) != 6741 or len(seqs) != 5875:
        raise ValueError("training set differs")
    combined = history11.joined(old, seqs)
    for name, rows, file in (
        ("R10", old, work / "r10/continuations.npz"),
        ("R11", combined, work / "r11/history.npz"),
    ):
        pack = context10.fit(rows, labels, history11.DEPTH, history11.MINIMUM)
        with np.load(file, allow_pickle=False) as fp:
            if set(pack) != set(fp.files) or any(
                not np.array_equal(fp[k], v) for k, v in pack.items()
            ):
                raise ValueError("training counts differ from " + name)
        yield name, rows, pack


def inventory(name, rows, pack):
    labels = pack["labels"].tolist()
    m = len(labels)
    h, y = context10.scan(rows, labels, history11.DEPTH)
    owner = np.repeat(np.arange(len(rows)), [len(r) for r in rows])
    results = []
    for s in "aiueo":
        i = labels.index(s)
        code = 0
        for n in range(1, history11.DEPTH + 1):
            code = code * (m + 1) + i + 1
            if n < 3:
                continue
            seen = h % (m + 1) ** n == code
            more = seen & (y == i)
            who, count = np.unique(owner[more], return_counts=True)
            kept = pack["keys"] // m == code
            if int(pack["count"][kept].sum()) != (
                int(seen.sum()) if seen.sum() >= history11.MINIMUM else 0
            ):
                raise ValueError("context not accounted for")
            results.append(
                {
                    "model": name,
                    "symbol": s,
                    "depth": n,
                    "stored": int(kept.any()),
                    "observations": int(seen.sum()),
                    "rows": len(np.unique(owner[seen])),
                    "continued": int(more.sum()),
                    "continuing_rows": len(who),
                    "most_votes": int(count.max(initial=0)),
                }
            )
    return results


def report(root, work, extra, cv, out):
    rows = []
    for name, seqs, pack in training(root, work, extra, cv):
        rows.extend(inventory(name, seqs, pack))
    write_csv(out, rows)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    for k in ("root", "work", "extra", "cv", "out"):
        ap.add_argument(k, type=Path)
    report(**vars(ap.parse_args()))
