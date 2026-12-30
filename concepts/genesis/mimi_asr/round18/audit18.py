"""Check the outside/inside and TinyASR speech-detector interventions from counts."""

import argparse
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from verify18 import COUNTS, SPEC, check, interval, read, validate

GROUPS = ("quiet", "outside", "inside", "floor")
TAKES = ("quiet", "outside")
METHODS = ("R17", "R18", "ja-Kana")


def check_edits(r):
    n, h, s, d, i, e = out = tuple(int(r[k]) for k in COUNTS)
    check(
        n == 6
        and min(out) >= 0
        and h == n - d + i
        and s + d + i == e
        and d + s <= n
        and e <= max(h, n),
        "bad edits",
    )
    return out


def inventory(rows, sets, systems):
    keys = {(g, i, k) for g in sets for i in range(64) for k in systems}
    d = {(r["group"], int(r["clip"]), r["method"]): check_edits(r) for r in rows}
    check(set(d) == keys and len(d) == len(rows), "missing or duplicate results")
    return d


def audit(folder):
    base = validate(read(folder / "rows.csv"))
    f = read(folder / "floor.csv")
    a = inventory(f, GROUPS, METHODS)
    b = read(folder / "vad.csv")
    v = inventory(b, TAKES, TAKES)
    for r in f:
        g, i, k = r["group"], int(r["clip"]), r["method"]
        if g in ("quiet", "floor"):
            check(
                base[g, i, k][:2] == (a[g, i, k], r["guard"]),
                "R18 or TinyASR input mismatch",
            )
    for g in GROUPS:
        for i in range(64):
            guards = {r["guard"] for r in f if r["group"] == g and int(r["clip"]) == i}
            check(len(guards) == 1, "mismatched guard")
            if "low" not in guards or a[g, i, "R17"][1]:
                check(a[g, i, "R17"] == a[g, i, "R18"], "unpermitted retry")
    for r in b:
        g, i, k = r["group"], int(r["clip"]), r["method"]
        same = r["same_text_as_native"]
        check(same in ("0", "1"), "text flag")
        if g == k:
            check(same == "1", "native output changed")
        if same == "1":
            check(a[g, i, "ja-Kana"] == v[g, i, k], "score drift")
    print("audio / VAD input   S   D   I   E   same text")
    for g in TAKES:
        for k in TAKES:
            total = np.sum([v[g, i, k] for i in range(64)], axis=0)[2:]
            same = sum(
                int(r["same_text_as_native"])
                for r in b
                if r["group"] == g and r["method"] == k
            )
            print(g, k, *total, same)
    print("R18 minus TinyASR, paired PER change in percentage points")
    for g in GROUPS:
        change = np.array(
            [a[g, i, "R18"][-1] - a[g, i, "ja-Kana"][-1] for i in range(64)]
        )
        ci = interval(change, np.full(64, 6), SPEC["seed"], SPEC["bootstrap"])
        print(
            g,
            round(float(change.mean() * 100 / 6), 3),
            ci,
            int((change < 0).sum()),
            int((change == 0).sum()),
            int((change > 0).sum()),
        )
    print("Common Voice grouped by R18 response   clips  N  S  D  I  E")
    for response in (True, False):
        clips = [
            i
            for i in range(SPEC["panels"]["cv"])
            if bool(base["cv", i, "R18"][0][1]) == response
        ]
        for k in ("R18", "ja-Kana"):
            scores = [base["cv", i, k][0] for i in clips]
            n, _, s, d, ins, errors = np.sum(np.array(scores).reshape(-1, 6), axis=0)
            print(response, k, len(clips), n, s, d, ins, errors)
    return a, v


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, nargs="?", default=HERE / "results")
    audit(parser.parse_args().folder)
