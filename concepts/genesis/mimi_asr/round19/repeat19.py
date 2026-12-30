"""Carry only the left-edge idea to a different JSUT set with stock R18."""

import json
import os
import sys
from pathlib import Path

import numpy as np

from link19 import probe
from mask19 import lab, wavpath
from score19 import edits, interval


def run(c, folder):
    import hear

    reader = hear.reader(Path(c["r3"]), Path(c["mimi_work"]) / "base6", "R18")
    folder.mkdir(mode=0o700, exist_ok=False)
    ids = range(583, 711)
    for j, i in enumerate(ids, 1):
        out = probe(reader, wavpath(c, i), ("base", "left"))
        (folder / f"{i}.json").write_text(json.dumps(out))
        if j % 32 == 0:
            print(j, flush=True, file=sys.stderr)
    n = []
    pairs = []
    for i in ids:
        ref = [p for a, b, p in lab(wavpath(c, i))]
        n.append(len(ref))
        r = json.loads((folder / f"{i}.json").read_text())
        pairs.append(
            [edits(ref, [p for p, a, b in r[k] if p != "_"]) for k in ("base", "left")]
        )
    mat = np.array(pairs)
    if sum(n) != 6102 or mat[:, 0, 0].sum() != 464:
        raise ValueError("stock mismatch")
    d = mat[:, 1, 0] - mat[:, 0, 0]
    return dict(
        clips=len(n),
        phones=sum(n),
        ESDI=mat.sum(0).tolist(),
        win=int((d < 0).sum()),
        tie=int((d == 0).sum()),
        loss=int((d > 0).sum()),
        CI=interval(d, np.array(n), 2019, 20000),
    )


if __name__ == "__main__":
    os.umask(0o077)
    print(
        json.dumps(
            run(json.loads(Path(sys.argv[1]).read_text()), Path(sys.argv[2])), indent=2
        )
    )
