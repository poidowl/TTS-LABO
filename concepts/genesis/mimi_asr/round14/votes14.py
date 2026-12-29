"""Count each short phone transition at most once in a training recording.

Keep the suffix inventory and lower order backoffs identical to R11/R12.
This is an alternative to treating repeated events as independent evidence.
"""

import argparse
from pathlib import Path

import context10
import numpy as np
from sources13 import training


def recount(rows, pack):
    labels = pack["labels"].tolist()
    m = len(labels)
    depth = int(pack["depth"])
    h, y = context10.scan(rows, labels, depth)
    owners = np.repeat(np.arange(len(rows), dtype=np.int64), [len(row) for row in rows])
    size = len(rows)
    if not size or bool(pack["distinct"]) or (m + 1) ** depth * m * size >= 2**63:
        raise ValueError("unsupported training size or history mode")
    old = pack["keys"]
    if (np.diff(old) <= 0).any():
        raise ValueError("unsorted histories")
    votes = np.zeros_like(pack["count"])
    for d in range(3, depth + 1):
        mod = (m + 1) ** d
        use = h >= mod // (m + 1)
        code = (h[use] % mod) * m + y[use]
        observed, count = np.unique(
            np.unique(code * size + owners[use]) // size, return_counts=True
        )
        keep = (old >= mod // (m + 1) * m) & (old < mod * m)
        at = np.searchsorted(observed, old[keep])
        if np.any(at >= len(observed)) or not np.array_equal(observed[at], old[keep]):
            raise ValueError("missing training observation")
        votes[keep] = count[at]
    if (votes < 1).any() or (votes > pack["count"]).any():
        raise ValueError("invalid row votes")
    return {**pack, "count": votes}


def train(root, work, extra, cv, out):
    for name, rows, pack in training(root, work, extra, cv):
        if name != "R11":
            continue
        v = recount(rows, pack)
        with np.load(work / "r6/rhythm.npz", allow_pickle=False) as model:
            context10.build(model["lm"], v, 0.85)
        out.parent.mkdir(exist_ok=True, parents=True)
        with out.open("xb") as f:
            np.savez_compressed(f, **v)
        print(
            "keys",
            len(v["keys"]),
            "changed",
            int((pack["count"] != v["count"]).sum()),
            "votes",
            int(pack["count"].sum()),
            int(v["count"].sum()),
        )


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    for k in ("root", "work", "extra", "cv", "out"):
        ap.add_argument(k, type=Path)
    train(**vars(ap.parse_args()))
