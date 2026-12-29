"""Pair MIMI with independent controls, using edit counts only."""

import argparse
import csv
import functools
import operator
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "round05"))
from stats5 import interval, write_csv

ROOT = Path(__file__).resolve().parent.parent
RIVALS = ("Whisper", "HuBERT")
OLD = ("j3", "cv3", "v3", "noise")
NEW = ("original", "mixed", "fleurs")
COLS = ("length", "errors", "S", "D", "I")
FIELDS = ("group", "clip", "method", *COLS)
METHODS = ("R10", "R11", "R12", *RIVALS)


def read(p):
    with p.open(encoding="utf-8", newline="") as stream:
        yield from csv.DictReader(stream)


def existing():
    for a in read(ROOT / "round03/results/scores.csv"):
        if a["panel"] in OLD and a["method"] in RIVALS:
            yield {
                "group": a["panel"],
                "clip": a["clip"],
                "length": a["ref"],
                **{k: a[k] for k in ("method", *COLS[1:])},
            }


def paired(rows, groups):
    base = []
    if any(g != "fleurs" for g in groups):
        base.extend(read(ROOT / "round12/results/paired.csv"))
    if "fleurs" in groups:
        base.extend(read(ROOT / "fleurs/results/paired.csv"))
    sizes = {"fleurs": 317, "original": 224, "mixed": 224, **dict.fromkeys(OLD, 24)}
    keys = [(g, i, m) for g in groups for i in range(sizes[g]) for m in METHODS[:3]]
    records = {}
    for a in base:
        if a["group"] not in groups or a["method"] not in METHODS[:3]:
            continue
        key = (a["group"], int(a["clip"]), a["method"])
        if key in records:
            raise ValueError("repeated base data")
        v = tuple(int(a[k]) for k in COLS)
        n, e, s, d, ins = v
        if n < 1 or min(v) < 0 or s + d > n or e != s + d + ins:
            raise ValueError("invalid base edits")
        records[key] = v
    if sorted(keys) != sorted(records):
        raise ValueError("incomplete base data")
    observed = set()
    for r in rows:
        g, i, m = r["group"], int(r["clip"]), r["method"]
        if (
            set(r) != set(FIELDS)
            or (g, i, m) in observed
            or m not in RIVALS
            or (g, i, "R12") not in records
        ):
            raise ValueError("unknown or repeated comparison key")
        observed.add((g, i, m))
        v = tuple(int(r[k]) for k in COLS)
        n, e, s, d, a = v
        if (
            min(v) < 0
            or s + d > n
            or e != s + d + a
            or any(n != records[g, i, j][0] for j in METHODS[:3])
        ):
            raise ValueError("mismatched reference or edit counts")
        records[g, i, m] = v
    if len(observed) != len(keys) // 3 * len(RIVALS):
        raise ValueError("missing rival data")
    idx = {g: [(g, i) for i in range(sizes[g])] for g in groups}
    if groups == OLD:
        idx = {
            "old72": functools.reduce(operator.iadd, [idx[g] for g in OLD[:3]], []),
            **idx,
        }
    return records, idx


def table(rows, groups):
    records, idx = paired(rows, groups)
    result = []
    for g, keys in idx.items():
        samples = {
            m: np.array([records[a, b, m] for a, b in keys], dtype=np.int64)
            for m in METHODS
        }
        n = samples["R12"][:, 0]
        for m in METHODS:
            vals = samples[m]
            diff = vals[:, 1] - samples["R12"][:, 1]
            low, high = interval(diff, n, 122914, 20000) if m != "R12" else (0.0, 0.0)
            result.append(
                {
                    "group": g,
                    "method": m,
                    "clips": len(keys),
                    **dict(zip(COLS, vals.sum(0).tolist(), strict=True)),
                    "PER": round(100 * int(vals[:, 1].sum()) / int(n.sum()), 3),
                    "median_PER": round(float(np.median(100 * vals[:, 1] / n)), 3),
                    "max_I": int(vals[:, 4].max()),
                    "empty": int(((vals[:, 3] == n) & (vals[:, 4] == 0)).sum()),
                    "R12_wins": int((diff > 0).sum()),
                    "ties": int((diff == 0).sum()),
                    "R12_losses": int((diff < 0).sum()),
                    "minus_R12_pp": round(100 * int(diff.sum()) / int(n.sum()), 3),
                    "low_pp": low,
                    "high_pp": high,
                }
            )
    return result


def recount(group):
    if group == "prior":
        return table(existing(), OLD)
    if group not in NEW:
        raise ValueError("unknown panel")
    return table(read(Path(__file__).parent / (group + ".csv")), (group,))


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("groups", nargs="+", choices=["prior", *NEW])
    ap.add_argument("--export", action="store_true")
    args = ap.parse_args()
    for group in args.groups:
        stats = recount(group)
        path = Path(__file__).parent / (group + "-totals.csv")
        if args.export:
            write_csv(path, stats)
        if list(read(path)) != [{k: str(v) for k, v in x.items()} for x in stats]:
            raise ValueError("failed to reproduce " + path.name)
        print("checked", path.name, len(stats))


if __name__ == "__main__":
    main()
