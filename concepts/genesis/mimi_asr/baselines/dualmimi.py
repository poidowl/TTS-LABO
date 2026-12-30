"""Decode the full 128 recordings already used for the vowel checks."""

import argparse
import json
import os
from pathlib import Path

import decode16
import run16
import trial15
from dataset import sha


def recordings(folder):
    spec = json.loads((trial15.HERE / "freeze.json").read_text())
    if trial15.fingerprints(folder, trial15.PRIMARY) != spec["new"]:
        raise ValueError("expected the R15 JSUT recordings with labels")
    return [p for p, _ in trial15.files(folder, trial15.PRIMARY)]


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    for k in ("work", "source", "out"):
        ap.add_argument(k, type=Path)
    args = ap.parse_args()
    run16.checked()
    paths = recordings(args.source)
    reader = run16.Reader12(args.work)
    run16.validate(reader, run16.run13.fe.LOCK)
    pred = {}
    for p in paths:
        seq, _, _, _, e = decode16.decode(reader, p, audit=True)
        pred[p.name] = {
            "sha256": sha(p),
            "R13": seq,
            "R16": [] if run16.voice16.abstain(e) else seq,
        }
    with args.out.open("x") as fp:
        json.dump(pred, fp)
    print(len(pred), "locked")
