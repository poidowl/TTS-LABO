"""After scoring, localize long runs in the private phone lists. No correction."""

import argparse
import json
from collections import Counter
from itertools import groupby
from pathlib import Path

from run_fleurs import METHODS, SPLIT, protocol
from verify10 import read
from verify_fleurs import verify


def describe(tokens, symbol="a", length=20):
    """Runs can cross a pause, which is absent from the scored phone list."""
    lens = [sum(1 for _ in g) if s == symbol else 0 for s, g in groupby(tokens)]
    if not lens:
        return 0, 0, False
    return max(lens), sum(n >= length for n in lens), max(lens[0], lens[-1]) >= length


def inspect(pred, results):
    verify(results)
    scores = read(results / "paired.csv")
    stats = {m: Counter() for m in METHODS}
    totals = [Counter(), Counter()]
    config = protocol()
    for i in range(SPLIT["clips"]):
        rec = json.loads((pred / f"{i:04d}.json").read_text())
        if (
            rec["protocol"] != config
            or rec["file"] != f"{i:04d}.wav"
            or tuple(rec["pred"]) != METHODS
        ):
            raise ValueError("wrong input")
        k = i * len(METHODS)
        rows = scores[k : k + len(METHODS)]
        for m, r in zip(METHODS, rows, strict=True):
            seq = rec["pred"][m]
            if len(seq) != r["length"] - r["D"] + r["I"]:
                raise ValueError("wrong hypothesis length")
            longest, count, edge = describe(seq)
            a = stats[m]
            a["longest"] = max(longest, a["longest"])
            a["affected"] += int(count > 0)
            a["edge"] += int(edge)
            a["multiple"] += int(count > 1)
        part = totals[int(describe(rec["pred"]["R12"])[1] > 0)]
        part["clips"] += 1
        for field in ("errors", "I"):
            part[field] += rows[-1][field] - rows[0][field]
    return {
        "by_method": stats,
        "delta_R12_minus_R10": {"no_long_run": totals[0], "long_run": totals[1]},
    }


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("pred", type=Path)
    ap.add_argument("results", type=Path)
    args = ap.parse_args()
    out = inspect(args.pred, args.results)
    print(json.dumps(out, indent=2))
