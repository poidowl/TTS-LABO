"""Recount R16 from paired anonymous rows, including source-clustered intervals."""

import argparse
import csv
import json
import sys
from collections import Counter
from pathlib import Path

import ambient16 as amb
import numpy as np

HERE = Path(__file__).resolve().parent
if __name__ == "__main__":
    sys.path.insert(0, str(HERE.parent / "round05"))
from stats5 import interval


def check(rows, spec):
    index = {}
    for row in rows:
        r = {k: (v if k in ("group", "kind") else int(v)) for k, v in row.items()}
        if set(r) != {
            "group",
            "kind",
            "clip",
            "fold",
            "block",
            "length",
            "S",
            "D",
            "I",
            "phones",
            "a",
            *spec["methods"],
        }:
            raise ValueError("wrong columns")
        g, i = r["group"], r["clip"]
        if (g, i) in index or any(n < 0 for n in r.values() if isinstance(n, int)):
            raise ValueError("duplicate or negative count")
        if any(r[k] > 1 for k in spec["methods"]) or r["R13"] or r["R16"] > r["joint"]:
            raise ValueError("invalid gate")
        if (
            r["a"] > r["phones"]
            or r["S"] + r["D"] > r["length"]
            or r["length"] - r["D"] + r["I"] != r["phones"]
        ):
            raise ValueError("invalid alignment")
        if (g in spec["refs"]) != bool(r["length"]):
            raise ValueError("reference mismatch")
        if g not in ("dev", "ambient") and (r["block"] != i or r["fold"]):
            raise ValueError("wrong block")
        index[g, i] = r
    if set(index) != {(g, i) for g, n in spec["sizes"].items() for i in range(n)}:
        raise ValueError("incomplete results")
    groups = {g: [index[g, i] for i in range(n)] for g, n in spec["sizes"].items()}
    for g, rs in groups.items():
        if sum(r["length"] for r in rs) != spec["refs"].get(g, 0):
            raise ValueError("wrong phone count")
    for g, folds in (("dev", (1, 2, 3)), ("ambient", (4, 5))):
        if Counter((r["fold"], r["kind"]) for r in groups[g]) != Counter(
            {(f, k): 8 for f in folds for k in amb.GROUPS}
        ):
            raise ValueError("wrong categories")
        blocks = {}
        for r in groups[g]:
            b = r["block"]
            if b > len(blocks) or blocks.setdefault(b, r["fold"]) != r["fold"]:
                raise ValueError("wrong source group")
    if sum(len({r["block"] for r in groups[g]}) for g in ("dev", "ambient")) != 455:
        raise ValueError("wrong source count")
    if [r["length"] for r in groups["original"]] != [
        r["length"] for r in groups["mixed"]
    ]:
        raise ValueError("unpaired voices")
    counts = Counter(r["kind"] for r in groups["mixed"])
    if set(counts) != set(amb.GROUPS) or not set(counts.values()) <= {7, 8}:
        raise ValueError("wrong mixtures")
    return groups


def summarize(rs, group, method, spec):
    def col(name):
        return np.array([r[name] for r in rs])

    active = col("phones") > 0
    veto = col(method)
    keep = 1 - veto
    blocks = col("block")
    n = col("length")
    changes = active * veto
    s, d, i = col("S") * keep, col("D") * keep + n * veto, col("I") * keep
    diff = s + d + i - col("S") - col("D") - col("I")

    # Primary difference in % of clips with output. For speech, use PER.
    def cluster(x):
        return np.bincount(blocks, weights=x)

    speech = bool(n.sum())
    numerator = diff if speech else -changes
    denominator = n if speech else np.ones_like(n)
    low, high = interval(
        cluster(numerator), cluster(denominator), spec["seed"], spec["bootstrap"]
    )
    return {
        "group": group,
        "method": method,
        "clips": len(rs),
        "sources": len(set(blocks)),
        "vetoes": veto.sum(),
        "active": (active * keep).sum(),
        "changed": changes.sum(),
        "phones": (col("phones") * keep).sum(),
        "a": (col("a") * keep).sum(),
        "length": n.sum(),
        "S": s.sum(),
        "D": d.sum(),
        "I": i.sum(),
        "errors": (s + d + i).sum() if speech else "",
        "metric": "PER" if speech else "active",
        "percent": round(
            100
            * float((s + d + i).sum() / n.sum() if speech else (active * keep).mean()),
            3,
        ),
        "delta_pp": round(100 * float(numerator.sum() / denominator.sum()), 3),
        "low": low,
        "high": high,
    }


def report(rows):
    spec = json.loads((HERE / "freeze.json").read_text())
    groups = check(rows, spec)
    return [
        summarize(rs, g, m, spec) for g, rs in groups.items() for m in spec["methods"]
    ]


def passed(totals):
    bank = {(r["group"], r["method"]): r for r in totals}
    a, b = [bank["ambient", m] for m in ("R13", "R16")]
    return bool(
        2 * b["active"] < a["active"]
        and 2 * b["phones"] < a["phones"]
        and b["high"] < 0
        and all(
            bank[g, "R16"]["changed"] == 0 for g in ("field15", "original", "mixed")
        )
    )


def read(path):
    with path.open(newline="") as fp:
        return list(csv.DictReader(fp))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("folder", nargs="?", type=Path, default=HERE / "results")
    folder = ap.parse_args().folder
    rebuilt = report(read(folder / "rows.csv"))
    if [{k: str(v) for k, v in r.items()} for r in rebuilt] != read(
        folder / "totals.csv"
    ):
        raise ValueError("totals changed")
    print(len(rebuilt), "paired summaries. R16 passed", passed(rebuilt))
