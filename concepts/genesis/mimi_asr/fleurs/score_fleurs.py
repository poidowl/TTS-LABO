"""Join sealed FLEURS predictions with fixed readings. Export only counts."""

import argparse
import json
import os
from pathlib import Path

import run_fleurs
import verify_fleurs as audit
from dataset import sha
from score10 import diagnostic
from stats5 import write_csv
from summary import edits


def compare(i, record, ref, protocol, methods):
    if (record["file"], record["input"], record["protocol"]) != (
        f"{i:04d}.wav",
        ref["sha256"],
        protocol,
    ) or tuple(record["pred"]) != methods:
        raise ValueError("mismatched audio, protocol or method")
    target = ref["phones"]
    for method in methods:
        hyp = record["pred"][method]
        if not isinstance(hyp, list) or not all(
            isinstance(x, str) and x and x != "_" for x in hyp
        ):
            raise ValueError("bad hypothesis")
        basic, extras = diagnostic(target, hyp)
        e, s, d, a = edits(target, hyp)
        if (s, d, a) != (basic["S"], basic["D"], basic["I"]):
            raise ValueError("alignment disagreement")
        yield {
            "group": "fleurs",
            "clip": i,
            "kind": ref["kind"],
            "guard": record["guard"],
            "mode": record["mode"],
            "method": method,
            "length": len(target),
            "errors": e,
            **basic,
            "matches": len(target) - s - d,
            **extras,
        }


def score(refs, pred, out):
    audit.sources()
    split = audit.SPLIT
    n = split["clips"]
    if sorted(p.name for p in pred.glob("*.json")) != [
        f"{i:04d}.json" for i in range(n)
    ]:
        raise ValueError("finish all predictions first")
    if sha(refs) != split["reference_sha256"]:
        raise ValueError("wrong reference split")
    labels = json.loads(refs.read_text())
    protocol = run_fleurs.protocol()
    rows = []
    for i in range(n):
        record = json.loads((pred / f"{i:04d}.json").read_text())
        rows.extend(compare(i, record, labels[f"{i:04d}.wav"], protocol, audit.METHODS))
    stats = audit.totals(rows)
    out.mkdir(exist_ok=False)
    write_csv(out / "paired.csv", rows)
    write_csv(out / "totals.csv", stats)
    audit.verify(out)


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    for name in ("refs", "pred", "out"):
        ap.add_argument(name, type=Path)
    score(**vars(ap.parse_args()))
