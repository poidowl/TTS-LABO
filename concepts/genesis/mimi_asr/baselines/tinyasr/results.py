"""Recount the TinyASR comparison from anonymous edits and existing MIMI data."""

import argparse
import csv
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "round05"))
from stats5 import interval

SCRIPTS = ("ja-Kana", "ja-Hira", "ja")
SIZES = {
    "fleurs": 317,
    "jsut": 128,
    "script": 128,
    "original": 224,
    "mixed": 224,
    "full": 64,
    "quiet": 64,
    "bed": 64,
    "mixed10": 64,
    "mixed0": 64,
    "ambient": 240,
}
CONTROLS = ("full", "quiet", "bed", "mixed10", "mixed0", "ambient")
NUM = ("N", "hyp", "S", "D", "I", "E")


def read_csv(path):
    with path.open(encoding="utf8", newline="") as f:
        return list(csv.DictReader(f))


def checked_rows(rows):
    expected = [
        (g, i, m)
        for g, n in SIZES.items()
        for i in range(n)
        for m in (("R17", "ja-Kana") if g in CONTROLS else ("R13", *SCRIPTS))
    ]
    if [(r["group"], r["clip"], r["method"]) for r in rows] != expected:
        raise ValueError("wrong or incomplete pair order")
    for r in rows:
        n, y, s, d, j, e = (r[k] for k in NUM)
        if (
            min(n, y, s, d, j, e) < 0
            or e != s + d + j
            or n - d + j != y
            or s + d > n
            or (n == 0) != (r["group"] in ("bed", "ambient"))
        ):
            raise ValueError("invalid edit counts")
    return rows


def frozen():
    out = {}
    for r in read_csv(ROOT / "round13/results/paired.csv"):
        if r["method"] == "R13" and r["group"] in ("fleurs", "original", "mixed"):
            out[r["group"], int(r["clip"])] = tuple(
                int(r[k]) for k in ("length", "S", "D", "I")
            )
    for r in read_csv(HERE.parent / "dual.csv"):
        if r["method"] == "R13":
            for g, t in [("jsut", "label"), ("script", "script")]:
                out[g, int(r["clip"])] = tuple(
                    int(r[t + s]) for s in ("", "_S", "_D", "_I")
                )
    for r in read_csv(ROOT / "round17/results/rows.csv"):
        if r["method"] == "R17":
            out[r["group"], int(r["clip"])] = tuple(
                int(r[k]) for k in ("length", "S", "D", "I")
            )
    for r in read_csv(ROOT / "round16/results/rows.csv"):
        if r["group"] == "ambient":
            out["ambient", int(r["clip"])] = (
                0,
                0,
                0,
                0 if int(r["R16"]) else int(r["phones"]),
            )
    return out


def totals(rows):
    refs = frozen()
    for g in SIZES:
        group = [r for r in rows if r["group"] == g]
        base = "R17" if g in CONTROLS else "R13"
        ref = [r for r in group if r["method"] == base]
        n = np.array([r["N"] for r in ref])
        for r in ref:
            if tuple(r[k] for k in ("N", "S", "D", "I")) != refs.pop((g, r["clip"])):
                raise ValueError("MIMI reference or prediction changed")
        for m in dict.fromkeys(r["method"] for r in group):
            rr = [r for r in group if r["method"] == m]
            if [r["N"] for r in rr] != n.tolist():
                raise ValueError("reference mismatch")
            diff = np.array([a["E"] - b["E"] for a, b in zip(ref, rr, strict=True)])
            total = {k: sum(r[k] for r in rr) for k in NUM}
            size = total["N"]
            low, high = (
                interval(diff, n, 123030, 20000) if size and m != base else ("", "")
            )
            yield dict(
                group=g,
                method=m,
                clips=len(rr),
                empty=sum(r["hyp"] == 0 for r in rr),
                **total,
                PER=round(100 * total["E"] / size, 3) if size else "",
                base_wins=int(sum(diff < 0)),
                ties=int(sum(diff == 0)),
                base_losses=int(sum(diff > 0)),
                delta_pp=round(float(100 * diff.sum() / size), 3) if size else "",
                low=low,
                high=high,
            )
    if refs:
        raise ValueError("unused control rows")


def ordered(rows):
    def key(r):
        return (
            list(SIZES).index(r["group"]),
            r["clip"],
            ("R13", "R17", *SCRIPTS).index(r["method"]),
        )

    return checked_rows(sorted(rows, key=key))


def read_counts(path):
    return [
        {k: int(v) if k in ("clip", *NUM) else v for k, v in r.items()}
        for r in read_csv(path)
    ]


def confirm(rows, path):
    if [{k: str(v) for k, v in r.items()} for r in rows] != read_csv(path):
        raise ValueError("summary differs: " + path.name)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("folder", nargs="?", type=Path, default=HERE)
    args = ap.parse_args()
    rows = checked_rows(read_counts(args.folder / "edits.csv"))
    report = list(totals(rows))
    confirm(report, args.folder / "summary.csv")
    print("Matched", len(rows), "counts and", len(report), "paired summaries.")


if __name__ == "__main__":
    main()
