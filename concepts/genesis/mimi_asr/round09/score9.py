"""Recreate inputs, validate prediction hashes, export numeric counts only."""

import argparse
from pathlib import Path

from score8 import score
from stats5 import write_csv
from verify7 import PARTS
from verify8 import component_rows
from verify9 import PANEL, SPEC, pairs, repeats, sources, totals, verify


def export(work, out):
    sources()
    rows = [r for part in PARTS for r in score(work, part, SPEC, "pred9")]
    kinds, data = pairs(rows)
    repeats(data)
    result = totals(rows, data, kinds)
    out.mkdir(exist_ok=False)
    write_csv(out / "paired.csv", rows)
    write_csv(out / "totals.csv", result)
    write_csv(out / "components.csv", component_rows(rows, SPEC, PANEL["clips"]))
    verify(out)
    for r in result:
        if r["group"] in PARTS[:3] or (
            r["group"] in ("dev172", "old72", "noise") and r["method"] == "R9"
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
                        "a_o",
                        "o_a",
                    )
                )
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", type=Path)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    export(args.work, args.out or args.work / "results9")
