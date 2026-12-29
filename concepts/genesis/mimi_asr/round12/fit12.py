"""Fit at a fixed frame budget, splitting context and data volume separately."""

import argparse
import hashlib
import os
from pathlib import Path

import context12
import numpy as np
from features import load
from listen5 import digest

TRAIN = {
    "plain": (True, False),
    "split": (True, True),
    "earlier": (False, True),
    "plain_earlier": (False, False),
}


def read(directory):
    info = load(directory / "targets.npz")
    path = directory / "matrix.f32"
    y = info["y"]
    ends = info["ends"]
    alpha = list(info["labels"])
    original = int(info["original"])
    with path.open("rb") as fp:
        if hashlib.file_digest(fp, "sha256").hexdigest() != str(info["sha256"]):
            raise ValueError("features do not match targets")
    if (
        original != 6741
        or len(ends) != 8406
        or ends[0] != 0
        or ends[original] != 2827221
        or ends[-1] != len(y)
        or len(y) != 3684885
        or np.any(np.diff(ends) <= 0)
        or path.stat().st_size != 4 * len(y) * context12.DIM
        or info["left"].shape != y.shape
        or info["right"].shape != y.shape
        or not str(info["basis"]) in ("window", "without_rank")
    ):
        raise ValueError("wrong frame split")
    x = np.memmap(path, dtype="f", mode="r").reshape(len(y), context12.DIM)
    return x, info, alpha, int(ends[original])


def train(directory, out, plans, seed=context12.SEED):
    z, info, alphabet, boundary = read(directory)
    y = info["y"]
    out.mkdir(parents=True, exist_ok=True)
    for name in plans:
        path = out / (name + ".npz")
        if path.exists():
            raise FileExistsError(path)
        extended, split = TRAIN[name]
        sel = context12.selection(
            y, len(y) if extended else boundary, alphabet.index("_"), seed=seed
        )
        model = context12.fit(
            z[sel], y[sel], info["left"][sel], info["right"][sel], alphabet, split
        )
        context12.validate(model, alphabet)
        with path.open("xb") as f:
            np.savez(
                f, **model, basis=info["basis"], extra=extended, split=split, seed=seed
            )
        print(name, len(sel), len(model["parent"]), digest(path), flush=True)


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("directory", type=Path)
    ap.add_argument("out", type=Path)
    ap.add_argument("plans", choices=TRAIN, nargs="+")
    ap.add_argument("--seed", type=int, default=context12.SEED)
    train(**vars(ap.parse_args()))
