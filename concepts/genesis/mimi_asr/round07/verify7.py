"""Recount paired edits including abstentions, guard outcomes and negative probes."""

import argparse
import csv
import hashlib
import json
from pathlib import Path

import numpy as np
from corrupt import BANDS, CONTROL, PER_CONTROL, assignments
from stats5 import COUNTS, INVENTORY, SIZES, interval, read_csv

HERE = Path(__file__).resolve().parent
SPEC = json.loads((HERE / "freeze.json").read_text())
GROUP = SPEC["benchmark"]
N = INVENTORY[GROUP]["clips"]
METHODS = tuple(SPEC["plans"])
REPEAT = ("tune5", "cvdev", "multi", "dev", "noise", "controls", "cv3", "j3", "v3")
PARTS = ("original", "mixed", "nonspeech", *REPEAT)


def check(rows):
    """Verify inputs' order and all invariants observable from counts."""
    kinds = {
        "original": ["original"] * N,
        "mixed": assignments(N, SPEC["noise_seed"]),
        "nonspeech": [k for k in CONTROL for _ in range(PER_CONTROL)],
        **{g: [g] * SIZES[g] for g in REPEAT},
    }
    prior = read_csv(HERE.parent / "round06/results/paired.csv")
    old = {
        (r["group"], r["clip"]): r
        for r in prior
        if r["method"] == "R6" and r["group"] in REPEAT
    }
    by_key = {}
    for r in rows:
        key = r["group"], r["clip"], r["method"]
        if key in by_key:
            raise ValueError("duplicate row")
        by_key[key] = r
    expected = {
        (g, i, m) for g, ks in kinds.items() for i in range(len(ks)) for m in METHODS
    }
    if by_key.keys() != expected:
        raise ValueError("unexpected or missing key")

    def counts(rec):
        return tuple(rec[k] for k in COUNTS)

    for g, ks in kinds.items():
        for i, k in enumerate(ks):
            baseline = by_key[g, i, "R6"]
            if g in REPEAT and counts(baseline) != counts(old[g, i]):
                raise ValueError(f"baseline changed at {g} {i}")
            if (
                g == "mixed"
                and baseline["length"] != by_key["original", i, "R6"]["length"]
            ):
                raise ValueError("unpaired reference lengths")
            rule = baseline["guard"], baseline["mode"]
            guard, mode = rule
            if guard not in ("low", "pass", "narrow", "diffuse") or mode not in (
                "raw",
                "fixed",
                "tracking",
            ):
                raise ValueError("invalid decision label")
            for m in METHODS:
                row = by_key[g, i, m]
                n, e, s, d, a, c = counts(row)
                if (
                    (row["guard"], row["mode"]) != rule
                    or row["kind"] != k
                    or n != baseline["length"]
                ):
                    raise ValueError("condition mismatch")
                if (
                    min(counts(row)) < 0
                    or s + d + a != e
                    or c + s + d != n
                    or (n == 0) != (g in ("controls", "nonspeech"))
                ):
                    raise ValueError("invalid edit counts")
                vetoed = guard == "low" or (
                    guard != "pass" and m not in ("R6", "no_vane")
                )
                if vetoed and (n != d or a):
                    raise ValueError("missing deletions on a rejected recording")
                if (
                    not vetoed
                    and (mode == "raw" or m == "vane_only")
                    and counts(row) != counts(baseline)
                ):
                    raise ValueError("raw decode and baseline disagree")
                if m == "R7":
                    if mode != "tracking" and counts(row) != counts(
                        by_key[g, i, "no_tracking"]
                    ):
                        raise ValueError("unexpected tracking difference")
                    if guard == "pass" and counts(row) != counts(
                        by_key[g, i, "no_vane"]
                    ):
                        raise ValueError("unexpected gate difference")
    if (
        sum(by_key["original", i, "R6"]["length"] for i in range(N))
        != INVENTORY[GROUP]["phones"]
    ):
        raise ValueError("unexpected number of phones")
    return by_key, kinds, len(old)


def summarize(rows):
    data, kinds, repeated = check(rows)
    return table(data, kinds, METHODS, REPEAT, SPEC), repeated


def table(data, kinds, methods, repeat, spec, baseline="R6"):
    index = {g: [(g, i) for i in range(len(v))] for g, v in kinds.items()}
    for g, names in [("mixed", BANDS), ("nonspeech", CONTROL)]:
        for k in names:
            index[g + "_" + k] = [
                (g, i) for i, label in enumerate(kinds[g]) if label == k
            ]
    for k, gs in [("dev172", repeat[:4]), ("old72", repeat[-3:])]:
        index[k] = [p for g in gs for p in index[g]]
    out = []
    for group, keys in index.items():
        ref = np.array([data[g, i, baseline]["errors"] for g, i in keys])
        for m in methods:
            rr = [data[g, i, m] for g, i in keys]
            totals = {k: sum(r[k] for r in rr) for k in COUNTS}
            n = totals["length"]
            delta = np.array([r["errors"] for r in rr]) - ref
            empties = sum(r["I"] + r["S"] + r["matches"] == 0 for r in rr)
            low = high = ""
            if m != baseline and group in ("mixed", "original"):
                b = spec["bootstrap"]
                low, high = interval(
                    delta,
                    np.array([r["length"] for r in rr]),
                    b["seed"],
                    b["resamples"],
                )
            out.append(
                {
                    "group": group,
                    "method": m,
                    "clips": len(rr),
                    "empty": empties,
                    **totals,
                    "PER": round(100 * totals["errors"] / n, 3) if n else "",
                    "delta_pp": round(100 * int(delta.sum()) / n, 3) if n else "",
                    "low_pp": low,
                    "high_pp": high,
                    "wins": int((delta < 0).sum()),
                    "ties": int((delta == 0).sum()),
                    "losses": int((delta > 0).sum()),
                }
            )
    return out


def verify(out):
    for file, h in SPEC["code"].items():
        if hashlib.sha256((HERE / file).read_bytes()).hexdigest() != h:
            raise ValueError("frozen input changed")
    if (
        hashlib.sha256((HERE.parent / "round06/freeze.json").read_bytes()).hexdigest()
        != SPEC["R6"]
    ):
        raise ValueError("baseline settings changed")
    rows = read_csv(out / "paired.csv")
    totals, n = summarize(rows)
    with (out / "totals.csv").open(newline="") as f:
        if list(csv.DictReader(f)) != [
            {k: str(x) for k, x in r.items()} for r in totals
        ]:
            raise ValueError("incorrect aggregate")
    print(
        "Verified",
        len(rows),
        "edit records,",
        len(totals),
        "aggregates and",
        n,
        "R6 repeats",
    )
    a = {(r["group"], r["method"]): r for r in totals}
    print("Mixed upper < 0", a["mixed", "R7"]["high_pp"] < 0)
    print(
        "Original upper < margin",
        a["original", "R7"]["high_pp"] < SPEC["degradation_margin_pp"],
    )
    print(
        "No increase in control insertions",
        a["nonspeech", "R7"]["I"] <= a["nonspeech", "R6"]["I"],
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("results", type=Path, nargs="?", default=HERE / "results")
    verify(p.parse_args().results)
