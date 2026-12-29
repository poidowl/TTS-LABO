"""Join references after inference. Only anonymous counts leave this step."""

import argparse
from pathlib import Path

import panels10
import verify10
from score7 import compare
from score8 import alignment
from stats5 import INVENTORY, write_csv
from verify7 import PARTS

VOWELS = frozenset("aiueo")


def diagnostic(ref, hyp):
    gloss = {k: 0 for k in verify10.DIAGNOSTICS}
    basic = {"S": 0, "D": 0, "I": 0}
    for a, b in alignment(ref, hyp):
        if a == b:
            continue
        if a is None or b is None:
            kind, s = ("I", b) if a is None else ("D", a)
            basic[kind] += 1
            if s in VOWELS:
                gloss[kind + "_vowel"] += 1
            elif s == "cl":
                gloss[kind + "_cl"] += 1
        else:
            basic["S"] += 1
            if (a, b) in (("a", "o"), ("o", "a")):
                gloss[a + "_" + b] += 1
    return basic, gloss


def score(work, part, spec, folder):
    details = {}

    def record(group, i, m, ref, hyp):
        details[group, i, m] = diagnostic(ref, hyp)

    rows = compare(
        work,
        part,
        spec,
        folder,
        record,
        panels={**INVENTORY, **panels10.RESERVES},
        locate=panels10.locate,
        stimuli=panels10.items,
    )
    for r in rows:
        basic, extra = details.pop((part, r["clip"], r["method"]))
        if any(r[k] != v for k, v in basic.items()):
            raise ValueError("alignment and R4 edit counts differ")
        yield {**r, **extra}


def export(
    work,
    out,
    spec=verify10.SPEC,
    folder="pred10",
    previous="round09",
    check=verify10.sources,
):
    check()
    rows = [r for g in PARTS for r in score(work, g, spec, folder)]
    stats, components, _ = verify10.tables(rows, spec, previous)
    out.mkdir(exist_ok=False)
    write_csv(out / "paired.csv", rows)
    write_csv(out / "totals.csv", stats)
    write_csv(out / "components.csv", components)
    verify10.verify(out, spec, previous, check)
    for r in stats:
        if r["group"] in PARTS[:3] or (
            r["method"] == spec["comparison"][0]
            and r["group"] in ("dev172", "old72", "noise", "controls")
        ):
            print(
                *(
                    r[k]
                    for k in (
                        "group",
                        "method",
                        "errors",
                        "PER",
                        "low_pp",
                        "high_pp",
                        *verify10.GAPS,
                    )
                )
            )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("work", type=Path)
    p.add_argument("--out", type=Path)
    a = p.parse_args()
    export(a.work, a.out or a.work / "results10")
