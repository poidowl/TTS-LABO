"""Verify counts and comparisons on held speech, repeated speech and negative controls."""

import argparse
import csv
import hashlib
import json
from collections import defaultdict
from pathlib import Path

import numpy as np
from corrupt import CONTROL, PER_CONTROL, assignments
from stats5 import COUNTS, INVENTORY, SIZES
from verify7 import REPEAT, table
from verify8 import CROSS, check_sources, component_rows, read_pairs

HERE = Path(__file__).resolve().parent
SPEC = json.loads((HERE / "freeze.json").read_text())
PANEL = INVENTORY[SPEC["benchmark"]]
SIGNATURE = (*COUNTS, *CROSS)
COLUMNS = {"group", "clip", "kind", "guard", "mode", "method", *SIGNATURE}


def sources(directory=HERE, spec=SPEC):
    check_sources()
    for file, expected in spec["code"].items():
        if hashlib.sha256((directory / file).read_bytes()).hexdigest() != expected:
            raise ValueError("incorrect frozen source " + file)


def conditions(panel, spec):
    n = panel["clips"]
    return {
        "original": ["original"] * n,
        "mixed": assignments(n, spec["noise_seed"]),
        "nonspeech": [label for label in CONTROL for _ in range(PER_CONTROL)],
        **{k: [k] * SIZES[k] for k in REPEAT},
    }


def values(row):
    return tuple(row[k] for k in SIGNATURE)


def valid_row(row, kind, base):
    n, e, s, d, i, c, ao, oa = values(row)
    if (
        set(row) != COLUMNS
        or min(values(row)) < 0
        or n != s + d + c
        or e != s + d + i
        or ao + oa > s
    ):
        raise ValueError("invalid edit counts or columns")
    guard, mode = row["guard"], row["mode"]
    if (
        (guard, mode, n) != (base["guard"], base["mode"], base["length"])
        or row["kind"] != kind
        or (n == 0) != (row["group"] in ("controls", "nonspeech"))
    ):
        raise ValueError("inconsistent comparison group or input")
    if mode not in SPEC["route"] or guard not in (
        "pass",
        "retry",
        "low",
        "steady",
        "tone",
        "diffuse",
        "rumble",
    ):
        raise ValueError("unknown guard or mode")
    if (guard == "retry" and mode != "fixed") or (
        guard not in ("pass", "retry") and (d != n or i or mode != "raw")
    ):
        raise ValueError("rejected phone must count as a deletion")


def pairs(rows, spec=SPEC, panel=PANEL):
    keys = conditions(panel, spec)
    methods = tuple(spec["plans"])
    expected = {
        (g, i, m) for g, seq in keys.items() for i in range(len(seq)) for m in methods
    }
    data = {(r["group"], r["clip"], r["method"]): r for r in rows}
    if set(data) != expected or len(data) != len(rows):
        raise ValueError("missing, duplicate, or unplanned measurement")
    name, ref = spec["comparison"]
    for g, seq in keys.items():
        for i, kind in enumerate(seq):
            sample = data[g, i, ref]
            if g == "mixed" and sample["length"] != data["original", i, ref]["length"]:
                raise ValueError("different reference on mixture")
            for m in methods:
                valid_row(data[g, i, m], kind, sample)
            if "route" in spec:
                actual = spec["route"][sample["mode"]]
                if values(data[g, i, name]) != values(data[g, i, actual]):
                    raise ValueError("wrong acoustic correction for input route")
    if (
        sum(data["original", i, ref]["length"] for i in range(panel["clips"]))
        != panel["phones"]
    ):
        raise ValueError("reference size changed")
    return keys, data


def repeats(data):
    old = read_pairs(HERE.parent / "round08/results/paired.csv")
    aliases = {"R8": "R8", "pairs_only": "unadjusted"}
    n = 0
    for x in old:
        if x["group"] in REPEAT and x["method"] in aliases:
            key = (x["group"], x["clip"], aliases[x["method"]])
            if data[key] != {**x, "method": key[2]}:
                raise ValueError(f"R8 prior mismatch at {key}")
            n += 1
    if n != len(aliases) * sum(SIZES[g] for g in REPEAT):
        raise ValueError("incomplete prior counts")
    return n


def totals(rows, data, groups, spec=SPEC, diagnostics=CROSS):
    baseline = spec["comparison"][1]
    items = table(data, groups, tuple(spec["plans"]), REPEAT, spec, baseline)
    extra = defaultdict(lambda: np.zeros(len(diagnostics), int))
    for r in rows:
        g, m = r["group"], r["method"]
        count = np.array([r[k] for k in diagnostics])
        extra[g, m] += count
        if g in ("mixed", "nonspeech"):
            extra[g + "_" + r["kind"], m] += count
        elif g in REPEAT[:4]:
            extra["dev172", m] += count
        elif g in REPEAT[-3:]:
            extra["old72", m] += count
    for item in items:
        values = extra[item["group"], item["method"]]
        item.update(zip(diagnostics, map(int, values), strict=True))
    return items


def match(path, expected):
    with path.open(newline="", encoding="utf-8") as f:
        if list(csv.DictReader(f)) != [
            {k: str(v) for k, v in x.items()} for x in expected
        ]:
            raise ValueError("failed to reproduce " + path.name)


def verify(directory):
    sources()
    rows = read_pairs(directory / "paired.csv")
    groups, data = pairs(rows)
    old = repeats(data)
    items = totals(rows, data, groups)
    match(directory / "totals.csv", items)
    match(directory / "components.csv", component_rows(rows, SPEC, PANEL["clips"]))
    print(
        "Verified",
        len(rows),
        "edit records,",
        old,
        "historical matches and",
        len(items),
        "totals",
    )
    index = {(t["group"], t["method"]): t for t in items}
    print("Original upper < 0", index["original", "R9"]["high_pp"] < 0)
    for group, field in [
        ("mixed", "errors"),
        ("original", "empty"),
        ("nonspeech", "I"),
    ]:
        print(
            group,
            field,
            "did not rise",
            index[group, "R9"][field] <= index[group, "R8"][field],
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", nargs="?", type=Path, default=HERE / "results")
    verify(parser.parse_args().path)
