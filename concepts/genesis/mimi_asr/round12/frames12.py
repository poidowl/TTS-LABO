"""Build one private, reproducible table of R11 coordinates for R12 fits.

Run in acc4. Only the extra recordings need alignment. Neither a held clip nor
a predicted transcript is an input. Minimal use of disk: one float matrix.
"""

import argparse
import hashlib
import json
import os
from pathlib import Path

import numpy as np
import warp9
import window11
from audit11 import training_paths
from background7 import read_input
from core import states
from features import load
from fit11 import neighbors
from listen5 import digest
from mixtures import align, fastcost, model_of, project
from rhythm import training_rows

HERE = Path(__file__).resolve().parent
BASIS = "without_rank"


def force(pack, model, f, phones):
    """Same R4 emissions and transitions as R6. Only score phones in the reading."""
    if not phones or "_" in phones:
        raise ValueError("expected nonempty reading without pauses")
    u = project(f, pack).astype("f")
    ids = np.unique([model.labels.index(s) for s in ["_", *phones]])
    cuts = np.r_[pack["index"], len(pack["mu"])]
    state = (ids[:, None] * 3 + np.arange(3)).reshape(-1)
    pieces = [np.arange(cuts[s], cuts[s + 1]) for s in state]
    select = np.concatenate(pieces)
    idx = np.r_[0, np.cumsum(list(map(len, pieces)))[:-1]]
    cost = fastcost(u, tuple(pack[name][select] for name in ("mu", "p", "det")))
    small = -np.logaddexp.reduceat(pack["logw"][None, select] - cost, idx, axis=1)
    scores = np.full((len(u), len(model.labels), 3), np.inf)
    scores[:, ids, :] = small.reshape(len(u), -1, 3)
    row = align(model, scores / 5, phones, f["level"])
    if [s for s, _, _ in row if s != "_"] != phones or row[-1][2] != len(u):
        raise ValueError("incorrect forced alignment")
    return row


def coords(f, large, rate, basis, length=None):
    """11th-round acoustic window. Clamp offsets to the current recording."""
    include = basis["A"].shape[0] == len(window11.OFFSETS) * 84
    x = window11.channels(warp9.remap(f, rate), large, include)
    n = len(x) if length is None else length
    if not 0 < n <= len(x):
        raise ValueError("training frames missing")
    z = window11.window(x[:n], np.array([0, n]), np.arange(n))
    return (z - basis["center"]) @ basis["A"]


def check_order(directory):
    """Require the exact private data selected by sources12, including file order."""
    info = json.loads((HERE / "training.json").read_text())
    rows = json.loads((directory / "phones.json").read_text())
    stamp = hashlib.sha256()
    names = [f"{i:04d}.wav" for i in range(info["clips"])]
    if set(rows) != set(names):
        raise ValueError("extra audio list mismatch")
    for name in names:
        stamp.update(hashlib.sha256((directory / name).read_bytes()).digest())
        stamp.update((" ".join(rows[name]) + "\n").encode())
    if stamp.hexdigest() != info["ordered_wav_and_phones_sha256"]:
        raise ValueError("extra audio or readings changed")
    return [(directory / k, rows[k]) for k in names]


def basis_for(work, name, labels):
    path = work / "r11" / (name + ".npz")
    expected = json.loads((HERE.parent / "round11/freeze.json").read_text())
    if (
        name not in ("window", "without_rank")
        or digest(path) != expected["models"][name]
    ):
        raise ValueError("wrong R11 acoustic projection")
    basis = load(path)
    window11.check(basis, labels, name == "window")
    return basis


def collect(work, extra, added, dest, basis=BASIS):
    more = check_order(added)
    large = load("large.npz")
    model = model_of(large)
    labels = model.labels
    frozen = basis_for(work, basis, labels)
    phone = load(work / "r6/phone.npz")
    cal = load(work / "r9/warp.npz")
    a, b = training_rows(extra, labels)
    rows = a + b
    original = len(rows)
    if original != 6741:
        raise ValueError("missing R4 or R6 training data")
    dest.mkdir(parents=True, exist_ok=False)
    fpath = dest / "matrix.f32"

    def emit(fp, f, row):
        rate = warp9.choose(f, large, phone, cal)
        z = coords(f, large, rate, frozen, row[-1][2])
        if z.dtype != np.float32 or not np.isfinite(z).all():
            raise ValueError("unexpected projection")
        z.tofile(fp)

    with fpath.open("xb") as fp:
        for i, (row, path) in enumerate(zip(rows, training_paths(extra), strict=True)):
            emit(fp, load(path), row)
            if (i + 1) % 1024 == 0:
                print(i + 1, "previous clips", flush=True)
        for i, (path, phones) in enumerate(more):
            f, _ = read_input(path)
            row = force(large, model, f, phones)
            emit(fp, f, row)
            rows.append(row)
            if (i + 1) % 256 == 0:
                print(i + 1, "additional clips", flush=True)
    y = np.concatenate(states(rows, labels))
    left, right = neighbors(rows, labels)
    ends = np.r_[0, np.cumsum([row[-1][2] for row in rows])]
    if fpath.stat().st_size != 4 * len(y) * window11.DIM or ends[-1] != len(y):
        raise ValueError("alignment and matrix disagree")
    with fpath.open("rb") as f:
        sha = hashlib.file_digest(f, "sha256").hexdigest()
    np.savez(
        dest / "targets.npz",
        y=y,
        left=left,
        right=right,
        ends=ends,
        original=original,
        labels=labels,
        basis=basis,
        sha256=sha,
    )
    print(basis, len(rows), len(y), sha, flush=True)


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    for name in ("work", "extra", "added", "dest"):
        ap.add_argument(name, type=Path)
    ap.add_argument("--basis", choices=("window", "without_rank"), default=BASIS)
    collect(**vars(ap.parse_args()))
