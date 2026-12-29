"""Offline scoring of full audio-only runs. Export counts only."""

import argparse
from pathlib import Path

from score7 import compare
from stats5 import write_csv
from verify7 import PARTS
from verify8 import SPEC, check_sources, component_rows, recount, verify


def alignment(ref, hyp):
    """Match the R4 backtrace rule on ties: diagonal, deletion, insertion."""
    gap = None
    grid = [list(range(len(hyp) + 1))]
    for i, x in enumerate(ref, 1):
        prev = grid[-1]
        row = [i]
        for j, y in enumerate(hyp, 1):
            row.append(min(prev[j - 1] + int(x != y), prev[j] + 1, row[j - 1] + 1))
        grid.append(row)
    i, j = len(ref), len(hyp)
    while i or j:
        if i and j and grid[i][j] == grid[i - 1][j - 1] + int(ref[i - 1] != hyp[j - 1]):
            i -= 1
            j -= 1
            yield ref[i], hyp[j]
        elif i and grid[i][j] == grid[i - 1][j] + 1:
            i -= 1
            yield ref[i], gap
        else:
            j -= 1
            yield gap, hyp[j]


def crosscounts(ref, hyp):
    s = d = a = ao = oa = 0
    for x, y in alignment(ref, hyp):
        if x == y:
            continue
        if x is None:
            a += 1
        elif y is None:
            d += 1
        else:
            s += 1
            ao += int(x == "a" and y == "o")
            oa += int(x == "o" and y == "a")
    return (s + d + a, s, d, a), ao, oa


def score(work, part, spec=SPEC, folder="pred8"):
    traced = {}

    def record(group, i, m, ref, hyp):
        traced[group, i, m] = crosscounts(ref, hyp)

    for r in compare(work, part, spec, folder, record):
        counts, ao, oa = traced.pop((part, r["clip"], r["method"]))
        if counts != tuple(r[k] for k in ("errors", "S", "D", "I")):
            raise ValueError("alignment and R4 edit counts differ")
        yield {**r, "a_o": ao, "o_a": oa}


def export(work, out):
    check_sources()
    rows = [r for g in PARTS for r in score(work, g)]
    totals, _ = recount(rows)
    out.mkdir(exist_ok=False)
    write_csv(out / "paired.csv", rows)
    write_csv(out / "totals.csv", totals)
    write_csv(out / "components.csv", component_rows(rows))
    verify(out)
    for r in totals:
        if (
            r["group"] in PARTS[:3]
            or r["method"] == "R8"
            and r["group"] in ("dev172", "old72", "controls", "noise")
        ):
            print(
                *(
                    r[k]
                    for k in (
                        "group",
                        "method",
                        "errors",
                        "PER",
                        "delta_pp",
                        "low_pp",
                        "high_pp",
                        "empty",
                        "a_o",
                        "o_a",
                    )
                )
            )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("work", type=Path)
    p.add_argument("--out", type=Path)
    args = p.parse_args()
    export(args.work, args.out or args.work / "results8")
