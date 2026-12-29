"""Offline audit of anonymous matched counts. No WAV, reference text or tables."""

import argparse
from pathlib import Path

import numpy as np
import run14
import verify9
import verify10
from corrupt import CONTROL, PER_CONTROL, assignments
from stats5 import COUNTS, interval
from verify13 import EXTRA, core

SWITCH = {"R13": "R12", "R14": "paired"}


def validate(rows, spec, switch=SWITCH):
    order = spec["sizes"]
    keys = [
        (g, i, m) for g, n in order.items() for i in range(n) for m in spec["methods"]
    ]
    index = {}
    types = {"nonspeech": [k for k in CONTROL for _ in range(PER_CONTROL)]}
    if "mixed" in order:
        types["mixed"] = assignments(order["mixed"], spec["noise_seed"])
    for key, r in zip(keys, rows, strict=True):
        g, i, m = key
        if key != (r["group"], r["clip"], r["method"]) or key in index:
            raise ValueError("wrong order, group or method")
        index[key] = r
        base = index[g, i, spec["methods"][0]]
        if g == "mixed" and r["length"] != index["original", i, m]["length"]:
            raise ValueError("unpaired references")
        verify9.valid_row(
            verify10.stripped(core(r)),
            types[g][i] if g in types else g,
            {**base, "mode": r["mode"]},
        )
        if not set(EXTRA) <= set(r) or r["adjusted"] not in (0, 1):
            raise ValueError("bad route flag")
        if r["adjusted"]:
            if m not in switch or r["guard"] != "pass" or r["mode"] != "fixed":
                raise ValueError("illegal adjustment")
        elif r["mode"] != base["mode"]:
            raise ValueError("unmarked route change")
        elif m in switch and r != {**index[g, i, switch[m]], "method": m}:
            raise ValueError("unadjusted route must be identical")
        if m in switch and index[g, i, next(iter(switch))]["adjusted"] != r["adjusted"]:
            raise ValueError("unequal treatment")
        length = r["length"] - r["D"] + r["I"]
        a, b = r["longest_a"], r["runs"]
        if not (0 <= a <= length and b >= 0 and (a >= 20) == bool(b)) or (
            b and a + 21 * (b - 1) > length
        ):
            raise ValueError("impossible sequence")
    return index


def summarize(rows, spec, switch=SWITCH):
    index = validate(rows, spec, switch)
    output = []
    for g, num in spec["sizes"].items():
        n = np.array([index[g, i, spec["methods"][0]]["length"] for i in range(num)])
        if n.sum() != spec["references"][g]:
            raise ValueError("wrong reference length")
        for m, b in spec["comparisons"]:
            sel = [index[g, i, m] for i in range(num)]
            delta = np.array(
                [r["errors"] - index[g, i, b]["errors"] for i, r in enumerate(sel)]
            )
            counts = {
                k: sum(r[k] for r in sel) for k in (*COUNTS, *verify10.DIAGNOSTICS)
            }
            length = counts["length"]
            low, high = (
                interval(delta, n, spec["seed"], spec["bootstrap"])
                if length and m != b
                else ("", "")
            )
            output.append(
                {
                    "group": g,
                    "method": m,
                    "baseline": b,
                    "clips": num,
                    **counts,
                    "PER": round(100 * counts["errors"] / length, 3) if length else "",
                    "delta_pp": round(100 * int(delta.sum()) / length, 3)
                    if length
                    else "",
                    "low_pp": low,
                    "high_pp": high,
                    "wins": int((delta < 0).sum()),
                    "ties": int((delta == 0).sum()),
                    "losses": int((delta > 0).sum()),
                    "empty": sum(r["length"] == r["D"] and not r["I"] for r in sel),
                    "adjusted": sum(r["adjusted"] for r in sel),
                    "repeated_clips": sum(bool(r["runs"]) for r in sel),
                    "longest_a": max(r["longest_a"] for r in sel),
                    "max_I": max(r["I"] for r in sel),
                }
            )
    return output


def decision(stats):
    data = {(r["group"], r["method"], r["baseline"]): r for r in stats}
    checks = {
        "primary " + b: data["field14", "R14", b]["high_pp"] < 0
        for b in ("R10", "R12", "R13")
    }
    for g, k in (
        ("original", "errors"),
        ("mixed", "errors"),
        ("nonspeech", "I"),
        ("original", "empty"),
        ("mixed", "empty"),
        ("field14", "empty"),
    ):
        checks[g + " " + k] = data[g, "R14", "R13"][k] <= data[g, "R13", "R12"][k]
    return checks


def read(folder):
    rows = verify10.read(folder / "paired.csv")
    for r in rows:
        for k in EXTRA:
            r[k] = int(r[k])
    return rows


def verify(folder):
    rows = read(folder)
    stats = summarize(rows, run14.checked())
    verify9.match(folder / "totals.csv", stats)
    print("verified", len(rows), "recordings x methods", decision(stats))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("folder", nargs="?", type=Path, default=run14.HERE / "results")
    verify(ap.parse_args().folder)
