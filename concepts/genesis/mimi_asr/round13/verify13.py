"""Verify all R13 results from anonymous counts and locked comparison sources."""

import argparse
from pathlib import Path

import numpy as np
import verify9
import verify10
from run13 import HERE, RESERVE, SIZES, checked, fe, panels10, verify12
from stats5 import COUNTS, interval

EXTRA = ("adjusted", "longest_a", "runs")


def core(r):
    return {k: v for k, v in r.items() if k not in EXTRA}


def check_rows(rows, spec):
    prior = {}
    for path in (
        HERE.parent / "fleurs/results/paired.csv",
        HERE.parent / "round12/results/paired.csv",
    ):
        for r in verify10.read(path):
            if r["group"] in SIZES and r["method"] in ("R10", "R12"):
                key = (r["group"], r["clip"], r["method"])
                if key in prior:
                    raise ValueError("duplicate reference")
                prior[key] = r
    idx = {}
    keys = [
        (g, i, m) for g, n in SIZES.items() for i in range(n) for m in spec["methods"]
    ]
    for r, k in zip(rows, keys, strict=True):
        g, i, m = k
        if (r["group"], r["clip"], r["method"]) != k:
            raise ValueError("wrong row order")
        basic = core(r)
        if g != "dev13" and m in ("R10", "R12"):
            known = prior.pop(k)
            if g == "fleurs":
                known["kind"] = "fleurs"
            if known != basic:
                raise ValueError("historical result not preserved")
        idx[k] = r
        base = idx[g, i, "R10"]
        # Check structural validity first. Corrected input may now use fixed.
        verify9.valid_row(
            verify10.stripped(basic), base["kind"], {**base, "mode": r["mode"]}
        )
        if set(r) - set(basic) != set(EXTRA):
            raise ValueError("missing diagnostic")
        if r["adjusted"] not in (0, 1):
            raise ValueError("invalid correction flag")
        if r["adjusted"]:
            if (
                m not in ("fixed", "R13")
                or r["guard"] != "pass"
                or r["mode"] != "fixed"
            ):
                raise ValueError("illegal correction")
        elif r["mode"] != base["mode"]:
            raise ValueError("unmarked route change")
        elif m in ("fixed", "R13") and {**idx[g, i, "R12"], "method": m} != r:
            raise ValueError("changed unadjusted result")
        n = r["length"] - r["D"] + r["I"]
        a, b = r["longest_a"], r["runs"]
        if (
            not 0 <= a <= n
            or b < 0
            or bool(b) != (a >= 20)
            or (b and a + 21 * (b - 1) > n)
        ):
            raise ValueError("impossible run")
    if prior:
        raise ValueError("missing historical data")
    return idx


def totals(rows):
    spec = checked()
    idx = check_rows(rows, spec)
    cv = panels10.RESERVES[verify12.design()["benchmark"]]
    sizes = {
        "dev13": RESERVE["phones"],
        "fleurs": fe.SPLIT["all"]["phones"],
        "original": cv["phones"],
        "mixed": cv["phones"],
        "nonspeech": 0,
    }
    output = []
    for g, count in SIZES.items():
        n = np.array([idx[g, i, "R10"]["length"] for i in range(count)])
        if n.sum() != sizes[g]:
            raise ValueError("incorrect reference length")
        for m, base in (
            ("R10", "R10"),
            ("R12", "R10"),
            ("fixed", "R12"),
            ("R13", "R12"),
            ("R13", "R10"),
            ("R13", "fixed"),
        ):
            selected = [idx[g, i, m] for i in range(count)]
            delta = np.array(
                [
                    r["errors"] - idx[g, i, base]["errors"]
                    for i, r in enumerate(selected)
                ]
            )
            totals = {
                k: sum(r[k] for r in selected) for k in (*COUNTS, *verify10.DIAGNOSTICS)
            }
            length = totals["length"]
            ci = (
                interval(delta, n, spec["seed"], spec["samples"])
                if length and m != base
                else ("", "")
            )
            output.append(
                {
                    "group": g,
                    "method": m,
                    "baseline": base,
                    "clips": count,
                    **totals,
                    "PER": round(100 * totals["errors"] / length, 3) if length else "",
                    "delta_pp": round(100 * int(delta.sum()) / length, 3)
                    if length
                    else "",
                    "low_pp": ci[0],
                    "high_pp": ci[1],
                    "wins": int((delta < 0).sum()),
                    "ties": int((delta == 0).sum()),
                    "losses": int((delta > 0).sum()),
                    "empty": sum(
                        r["length"] == r["D"] and not r["I"] for r in selected
                    ),
                    "adjusted": sum(r["adjusted"] for r in selected),
                    "repeated_clips": sum(bool(r["runs"]) for r in selected),
                    "max_a": max(r["longest_a"] for r in selected),
                    "max_I": max(r["I"] for r in selected),
                }
            )
    return output


def decision(stats):
    index = {(r["group"], r["method"], r["baseline"]): r for r in stats}
    tests = {k: index["dev13", "R13", k]["high_pp"] < 0 for k in ("R12", "R10")}
    for g, field in (
        ("original", "errors"),
        ("mixed", "errors"),
        ("nonspeech", "I"),
        ("dev13", "empty"),
        ("original", "empty"),
        ("mixed", "empty"),
    ):
        tests[g + " " + field] = (
            index[g, "R13", "R12"][field] <= index[g, "R12", "R10"][field]
        )
    return tests


def verify(folder):
    rows = verify10.read(folder / "paired.csv")
    for r in rows:
        for k in EXTRA:
            r[k] = int(r[k])
    stats = totals(rows)
    verify9.match(folder / "totals.csv", stats)
    print("verified", len(rows), "observations", decision(stats))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("folder", nargs="?", type=Path, default=HERE / "results")
    verify(ap.parse_args().folder)
