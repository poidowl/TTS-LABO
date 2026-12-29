"""Verify R8 using public counts, without audio, paths, speakers or transcriptions."""

import argparse
import csv
import hashlib
import json
from pathlib import Path

import numpy as np
from corrupt import CONTROL, PER_CONTROL, assignments
from stats5 import COUNTS, INVENTORY, SIZES, interval, read_csv
from verify7 import REPEAT, table

HERE = Path(__file__).resolve().parent
SPEC = json.loads((HERE / "freeze.json").read_text())
METHODS = tuple(SPEC["plans"])
PANEL = INVENTORY[SPEC["benchmark"]]
N = PANEL["clips"]
CROSS = ("a_o", "o_a")


def read_pairs(path):
    rows = read_csv(path)
    for r in rows:
        for k in CROSS:
            r[k] = int(r[k])
    return rows


def check_sources():
    files = dict(SPEC["code"])
    files["../round06/freeze.json"] = SPEC["R6"]
    for rel, h in files.items():
        if hashlib.sha256((HERE / rel).read_bytes()).hexdigest() != h:
            raise ValueError(f"frozen input mismatch: {rel}")


def counts(v):
    return tuple(v[k] for k in COUNTS)


def check(rows):
    kinds = {
        "original": ["original"] * N,
        "mixed": assignments(N, SPEC["noise_seed"]),
        "nonspeech": [s for s in CONTROL for _ in range(PER_CONTROL)],
        **{g: [g] * SIZES[g] for g in REPEAT},
    }
    keyed = {(r["group"], r["clip"], r["method"]): r for r in rows}
    expected = {
        (g, i, m) for g, s in kinds.items() for i in range(len(s)) for m in METHODS
    }
    if len(keyed) != len(rows) or keyed.keys() != expected:
        raise ValueError("duplicate, missing or unknown edit record")
    baseline = read_csv(HERE.parent / "round06/results/paired.csv")
    old = {
        (r["group"], r["clip"], r["method"]): counts(r)
        for r in baseline
        if r["method"] in ("R4", "R6") and r["group"] in REPEAT
    }
    for g, keys in kinds.items():
        for i, kind in enumerate(keys):
            base = keyed[g, i, "R6"]
            guard, mode = base["guard"], base["mode"]
            if (
                guard
                not in ("low", "pass", "retry", "rumble", "tone", "steady", "diffuse")
                or mode not in ("raw", "fixed", "tracking")
                or guard == "retry"
                and mode != "fixed"
                or guard not in ("pass", "retry")
                and mode != "raw"
            ):
                raise ValueError("invalid input route")
            if g == "mixed" and base["length"] != keyed["original", i, "R6"]["length"]:
                raise ValueError("original and mixture unpaired")
            for method, (pre, _) in SPEC["plans"].items():
                key = (g, i, method)
                r = keyed[key]
                if g in REPEAT and method in ("R4", "R6") and old[key] != counts(r):
                    raise ValueError(f"baseline changed {key}")
                n, e, s, d, a, c = counts(r)
                if (
                    n != base["length"]
                    or r["kind"] != kind
                    or (r["guard"], r["mode"]) != (guard, mode)
                    or (n == 0) != (g in ("controls", "nonspeech"))
                ):
                    raise ValueError("condition mismatch")
                if (
                    min(counts(r)) < 0
                    or e != s + d + a
                    or n != s + d + c
                    or min(r[k] for k in CROSS) < 0
                    or sum(r[k] for k in CROSS) > s
                ):
                    raise ValueError("invalid alignment counts")
                empty = (
                    guard == "low"
                    or (pre and guard not in ("pass", "retry"))
                    or (not pre and guard == "retry")
                )
                if empty and (d != n or a):
                    raise ValueError("abstention not counted as all deletions")
            if mode == "raw" and guard == "pass":
                for a, b in [("R6", "front_only"), ("R8", "no_front")]:
                    l, r = keyed[g, i, a], keyed[g, i, b]
                    if any(l[k] != r[k] for k in COUNTS + CROSS):
                        raise ValueError("shared raw paths do not agree")
    if sum(keyed["original", i, "R6"]["length"] for i in range(N)) != PANEL["phones"]:
        raise ValueError("different primary denominator")
    return keyed, kinds, len(old)


def recount(rows):
    data, kinds, repeats = check(rows)
    totals = table(data, kinds, METHODS, REPEAT, SPEC)
    for t in totals:
        g, m = t["group"], t["method"]
        if g == "dev172":
            parts = REPEAT[:4]
        elif g == "old72":
            parts = REPEAT[-3:]
        else:
            parts = (g,)
        sample = [
            r
            for r in rows
            if r["method"] == m
            and (r["group"] in parts or r["group"] + "_" + r["kind"] == g)
        ]
        if len(sample) != t["clips"]:
            raise ValueError("bad diagnostic grouping")
        for k in CROSS:
            t[k] = sum(r[k] for r in sample)
    return totals, repeats


def component_rows(pairs, spec=SPEC, n_clips=N):
    """Compare the same recording twice. Interactions mean these costs do not add."""
    by_key = {(r["group"], r["clip"], r["method"]): r for r in pairs}
    base = spec["comparison"][0]
    b = spec["bootstrap"]
    stats = []
    for group in ("original", "mixed"):
        for other in spec["plans"]:
            if other == base:
                continue
            p = [by_key[group, i, base] for i in range(n_clips)]
            q = [by_key[group, i, other] for i in range(n_clips)]
            differences = np.array(
                [
                    [l[k] - r[k] for k in ("errors", "S", "D", "I", *CROSS)]
                    for l, r in zip(p, q, strict=True)
                ]
            )
            diff = differences[:, 0]
            n = np.array([r["length"] for r in p])
            lo, hi = interval(diff, n, b["seed"], b["resamples"])
            stats.append(
                {
                    "group": group,
                    "method": base,
                    "reference": other,
                    **{
                        name: int(value)
                        for name, value in zip(
                            ("errors", "S", "D", "I", *CROSS),
                            differences.sum(0),
                            strict=True,
                        )
                    },
                    "delta_pp": round(100 * int(diff.sum()) / int(n.sum()), 3),
                    "low_pp": lo,
                    "high_pp": hi,
                    "wins": int((diff < 0).sum()),
                    "ties": int((diff == 0).sum()),
                    "losses": int((diff > 0).sum()),
                }
            )
    return stats


def verify(root):
    check_sources()
    rows = read_pairs(root / "paired.csv")
    totals, n = recount(rows)
    for name, expected in [("totals", totals), ("components", component_rows(rows))]:
        with (root / (name + ".csv")).open(newline="") as fp:
            if list(csv.DictReader(fp)) != [
                {k: str(v) for k, v in r.items()} for r in expected
            ]:
                raise ValueError("incorrect " + name)
    print(
        "Verified",
        len(rows),
        "edit records,",
        n,
        "R4/R6 repeats and",
        len(totals),
        "summaries",
    )
    a = {(r["group"], r["method"]): r for r in totals}
    for g in ["original", "mixed"]:
        print(g, "upper < 0", a[g, "R8"]["high_pp"] < 0)
    for g, k in [("original", "empty"), ("nonspeech", "I")]:
        print("No increase in", g, k, a[g, "R8"][k] <= a[g, "R6"][k])


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("root", type=Path, nargs="?", default=HERE / "results")
    verify(p.parse_args().root)
