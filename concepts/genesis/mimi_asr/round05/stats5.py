"""Recount anonymized edit records and paired PER differences using only NumPy."""

import argparse
import csv
import json
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent
SPEC = json.loads((ROOT / "freeze.json").read_text())
INVENTORY = json.loads((ROOT / "splits.json").read_text())["panels"]
COUNTS = ("length", "errors", "S", "D", "I", "matches")
SIZES = {
    "dev": 12,
    "multi": 8,
    "controls": 4,
    "j3": 24,
    "v3": 24,
    "cv3": 24,
    "noise": 24,
}
SIZES.update({k: v["clips"] for k, v in INVENTORY.items()})
DEV = ("tune5", "cvdev", "dev", "multi")
PANELS = (SPEC["benchmark"], *DEV, *SPEC["diagnostics"])


def read_csv(path):
    with path.open(newline="", encoding="utf-8") as fp:
        rows = list(csv.DictReader(fp))
    for row in rows:
        for k in ("clip", *COUNTS):
            row[k] = int(row[k])
    return rows


def write_csv(path, rows):
    with path.open("x", newline="", encoding="utf-8") as fp:
        writer = csv.DictWriter(fp, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def verify(rows, panels, methods):
    expected = {(g, i, k) for g in panels for i in range(SIZES[g]) for k in methods}
    lengths = {}
    for row in rows:
        g, i, k = row["group"], row["clip"], row["method"]
        key = (g, i, k)
        if key not in expected:
            raise ValueError(f"unexpected or repeated key {key}")
        expected.remove(key)
        n, e, s, d, a, c = (row[j] for j in COUNTS)
        if (
            min(n, e, s, d, a, c) < 0
            or s + d + a != e
            or n != c + s + d
            or (n == 0) != (g == "controls")
            or lengths.setdefault((g, i), n) != n
        ):
            raise ValueError(f"invalid edit counts {key}")
    if expected:
        raise ValueError(f"{len(expected)} missing rows")
    for g in panels:
        if (
            g in INVENTORY
            and sum(lengths[g, i] for i in range(SIZES[g])) != INVENTORY[g]["phones"]
        ):
            raise ValueError(f"reference length mismatch in {g}")


def interval(diff, n, seed, resamples):
    """Percentile interval, resampling paired recordings, preserving denominators."""
    rng = np.random.default_rng(seed)
    samples = []
    for i in range(0, resamples, 500):
        take = rng.integers(len(n), size=(min(500, resamples - i), len(n)))
        samples.append(100 * diff[take].sum(1) / n[take].sum(1))
    return [
        round(float(v), 3) for v in np.percentile(np.concatenate(samples), [2.5, 97.5])
    ]


def describe(rows, panels, spec):
    methods = list(spec["plans"])
    verify(rows, panels, methods)
    data = {(r["group"], r["clip"], r["method"]): r for r in rows}
    ref = spec["comparison"][1]
    groups = {g: [g] for g in panels}
    if set(DEV) <= set(panels):
        groups["dev172"] = DEV
    table = []
    for group, keys in groups.items():
        order = [(g, i) for g in keys for i in range(SIZES[g])]
        base = np.array([data[g, i, ref]["errors"] for g, i in order])
        lengths = np.array([data[g, i, ref]["length"] for g, i in order])
        for k in methods:
            arr = [data[g, i, k] for g, i in order]
            counts = {j: sum(r[j] for r in arr) for j in COUNTS}
            n = counts["length"]
            diff = np.array([r["errors"] for r in arr]) - base
            low, high = "", ""
            if group == spec["benchmark"] and k != ref:
                b = spec["bootstrap"]
                low, high = interval(diff, lengths, b["seed"], b["resamples"])
            table.append(
                {
                    "group": group,
                    "method": k,
                    **counts,
                    "PER": round(100 * counts["errors"] / n, 3) if n else "",
                    "delta_pp": round(100 * int(diff.sum()) / n, 3) if n else "",
                    "low_pp": low,
                    "high_pp": high,
                    "wins": int((diff < 0).sum()),
                    "ties": int((diff == 0).sum()),
                    "losses": int((diff > 0).sum()),
                }
            )
    return table


def recount(root, panels, spec):
    saved = read_csv(root / "paired.csv")
    tab = describe(saved, panels, spec)
    with (root / "totals.csv").open() as fp:
        if list(csv.DictReader(fp)) != [{k: str(x) for k, x in r.items()} for r in tab]:
            raise ValueError("totals do not reproduce")
    return saved, tab


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("results", nargs="?", type=Path, default=ROOT / "results")
    args = parser.parse_args()
    rows, totals = recount(args.results, PANELS, SPEC)
    fourth = read_csv(ROOT.parent / "round04/results/hits-paired.csv")
    prior = {(r["group"], r["clip"]): r for r in fourth if r["method"] == "R4"}
    same = [r for r in rows if r["method"] == "R4" and (r["group"], r["clip"]) in prior]
    if len(same) != 216 or any(r != prior[r["group"], r["clip"]] for r in same):
        raise ValueError("R4 baseline changed")
    print(
        "Verified",
        len(rows),
        "records,",
        len(same),
        "R4 replications and",
        len(totals),
        "summaries",
    )
