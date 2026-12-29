"""Account for the R10 -> R11 and R10 -> R12 changes on previously scored recordings."""

import argparse
import json
from pathlib import Path

import numpy as np
from dataset import sha
from explain13 import DESIGNS, TERMS, fe
from repeats import describe
from stats5 import write_csv
from summary import edits
from verify10 import read
from verify_fleurs import verify


def swap(records, method):
    subset = [
        r
        for r in records
        if describe(r["hyp"][method])[1] and not describe(r["hyp"]["R10"])[1]
    ]
    if not subset:
        return []
    x = np.array([[r["cost"][method][k] for k in ("R10", method)] for r in subset])
    if not np.isfinite(x).all() or x.shape != (len(subset), 2, len(TERMS)):
        raise ValueError("incomplete cost ledger")
    shift = x[:, 1, :] - x[:, 0, :]
    if not np.allclose(shift[:, [0, 4, 5, 6]], 0):
        raise ValueError("shared terms changed")
    a, b = x.sum(2).T
    return [
        {
            "method": method,
            "clips": len(x),
            "term": term,
            "delta_cost": round(float(shift[:, i].sum()), 3),
            "favors_new": int((shift[:, i] < -1.0e-3).sum()),
            "flips": int(((a > 0) & (b < 0)).sum()),
            "alone_flips": int(((a > 0) & (a + shift[:, i] < 0)).sum()),
            "revert_flips": int(((b < 0) & (b - shift[:, i] > 0)).sum()),
        }
        for i, term in enumerate(TERMS)
    ]


def factors(records, refs):
    previous = np.array(
        [[describe(r["hyp"][k])[1] > 0 for k in fe.METHODS] for r in records]
    )
    using = previous.any(1)
    methods = []
    for k, (graph, level, model) in DESIGNS.items():
        err = np.array(
            [edits(y, r["hyp"][k]) for y, r in zip(refs, records, strict=True)]
        )
        long = np.array([describe(r["hyp"][k])[1] > 0 for r in records])
        e, s, d, i = err.sum(0).tolist()
        methods.append(
            {
                "method": k,
                "graph": graph,
                "support": level,
                "acoustic": model,
                "clips": len(refs),
                "repeated": int(long.sum()),
                "from_selected": int(long[using].sum()),
                "additional": int(long[~using].sum()),
                "errors": e,
                "S": s,
                "D": d,
                "I": i,
                "selected_errors": int(err[using, 0].sum()),
                "other_errors": int(err[~using, 0].sum()),
                "PER": round(100 * e / sum(map(len, refs)), 3),
            }
        )
    return methods


def collect(folder, pred, refs, out):
    verify(fe.HERE / "results")
    if sha(refs) != fe.SPLIT["reference_sha256"]:
        raise ValueError("incorrect external references")
    labels = json.loads(refs.read_text())
    config = fe.protocol()
    records = []
    targets = []
    if sorted(f.stem for f in folder.glob("*.json")) != [
        f"{i:04d}" for i in range(fe.SPLIT["clips"])
    ]:
        raise ValueError("incomplete replay")
    for i, (name, item) in enumerate(labels.items()):
        if name != f"{i:04d}.wav":
            raise ValueError("unexpected name")
        base = json.loads((pred / f"{i:04d}.json").read_text())
        rec = json.loads((folder / f"{i:04d}.json").read_text())
        if (
            rec["input"] != item["sha256"]
            or base["input"] != rec["input"]
            or base["protocol"] != config
            or tuple(rec["hyp"]) != tuple(DESIGNS)
        ):
            raise ValueError("not the same experiment")
        if any(rec["hyp"][m] != base["pred"][m] for m in fe.METHODS):
            raise ValueError("frozen path mismatch")
        records.append(rec)
        targets.append(item["phones"])
    rows = factors(records, targets)
    old = read(fe.HERE / "results/paired.csv")
    for r in rows:
        if r["method"] in fe.METHODS and any(
            r[k] != sum(v[k] for v in old if v["method"] == r["method"])
            for k in ("errors", "S", "D", "I")
        ):
            raise ValueError("incorrect error count")
    out.mkdir(exist_ok=False)
    write_csv(out / "factors.csv", rows)
    write_csv(out / "swaps.csv", swap(records, "R11") + swap(records, "R12"))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    for k in ("folder", "pred", "refs", "out"):
        ap.add_argument(k, type=Path)
    collect(**vars(ap.parse_args()))
