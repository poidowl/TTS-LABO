"""Recover exactly the Fisher coordinates used by R4 without loading x.f32 into RAM.

Call training functions from the private R3/acc4 directory. mmaps stay there.
"""

import argparse
import os
from pathlib import Path

import numpy as np
from core import read, states
from features import load
from fit import samples


def training():
    files, rows = samples()
    rows.extend(read("extra.json"))
    if len(files) != 1080 or len(rows) != 3480:
        raise ValueError("R4 training subset incomplete")
    return rows


def recover(pack, rows):
    d = pack["A"].shape[0]
    y = np.concatenate(states(rows, list(pack["labels"])))
    x = np.memmap("x.f32", mode="r", dtype="f").reshape(-1, d)
    if len(y) != len(x):
        raise ValueError("R4 alignment length mismatch")
    u = np.empty((len(y), pack["A"].shape[1]), "f")
    for start in range(0, len(x), 4096):
        h = x[start : start + 4096]
        u[start : start + len(h)] = (h - pack["center"]) @ pack["A"]
    return u, y


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dest", type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    args.dest.mkdir(parents=True, exist_ok=True)
    u, y = recover(load("large.npz"), training())
    for name, arr in (("u", u), ("y", y)):
        with (args.dest / f"{name}.npy").open("xb") as fp:
            np.save(fp, arr)
    print(len(y), "frames", u.shape[1], "dimensions")
