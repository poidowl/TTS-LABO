"""Rebuild all reported comparisons from count-only rows. No audio required."""

import argparse
import json
from pathlib import Path

import verify9
from stats5 import SIZES
from verify7 import REPEAT
from verify8 import CROSS, component_rows, read_pairs

HERE = Path(__file__).resolve().parent
SPEC = json.loads((HERE / "freeze.json").read_text())
RESERVES = json.loads((HERE.parent / "round09/reserves.json").read_text())["panels"]
GAPS = ("D_cl", "I_cl", "D_vowel", "I_vowel")
DIAGNOSTICS = (*CROSS, *GAPS)


def stripped(record):
    """Require exactly the old columns plus the four new gap counts."""
    counts = {k: v for k, v in record.items() if k not in GAPS}
    if set(counts) != verify9.COLUMNS or not set(GAPS) <= record.keys():
        raise ValueError("unknown or missing column")
    if min(record[k] for k in GAPS) < 0 or any(
        record[k + "_cl"] + record[k + "_vowel"] > record[k] for k in ("D", "I")
    ):
        raise ValueError("invalid gap count")
    return counts


def read(path):
    rows = read_pairs(path)
    for r in rows:
        for k in GAPS:
            r[k] = int(r[k])
    return rows


def repeats(data, prior, methods):
    before = {
        (r["group"], r["clip"], r["method"]): r
        for r in prior
        if r["group"] in REPEAT and r["method"] in methods
    }
    if len(before) != len(methods) * sum(SIZES[g] for g in REPEAT):
        raise ValueError("missing historical comparison")
    for key, measurement in before.items():
        if data[key] != measurement:
            raise ValueError(f"prior mismatch at {key}")
    return len(before)


def tables(rows, spec=SPEC, previous="round09"):
    panel = RESERVES[spec["benchmark"]]
    first = [stripped(r) for r in rows]
    kinds, base = verify9.pairs(first, spec, panel)
    old_path = HERE.parent / previous / "results/paired.csv"
    if previous == "round09":
        prior = read_pairs(old_path)
        current = base
    else:
        prior = read(old_path)
        current = {(r["group"], r["clip"], r["method"]): r for r in rows}
    shared = set(spec["plans"]) & {r["method"] for r in prior}
    if spec["comparison"][1] not in shared:
        raise ValueError("cannot check repeated baseline")
    matched = repeats(current, prior, shared)
    stats = verify9.totals(rows, base, kinds, spec, DIAGNOSTICS)
    return stats, component_rows(rows, spec, panel["clips"]), matched


def decision(stats, spec=SPEC):
    ix = {(r["group"], r["method"]): r for r in stats}
    new, ref = spec["comparison"]
    checks = {"original upper < 0": ix["original", new]["high_pp"] < 0}
    for group, field in [
        ("mixed", "errors"),
        ("original", "empty"),
        ("nonspeech", "I"),
    ]:
        checks[f"{group} {field} did not rise"] = (
            ix[group, new][field] <= ix[group, ref][field]
        )
    return checks


def sources():
    verify9.sources()
    verify9.sources(HERE, SPEC)


def verify(directory, spec=SPEC, previous="round09", check=sources):
    check()
    rows = read(directory / "paired.csv")
    stats, components, n = tables(rows, spec, previous)
    verify9.match(directory / "totals.csv", stats)
    verify9.match(directory / "components.csv", components)
    print(
        "Verified",
        len(rows),
        "rows,",
        n,
        "historical matches,",
        len(stats),
        "totals and",
        len(components),
        "paired comparisons",
    )
    for case, outcome in decision(stats, spec).items():
        print(case, outcome)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", nargs="?", type=Path, default=HERE / "results")
    verify(parser.parse_args().path)
