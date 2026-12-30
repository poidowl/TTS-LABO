"""Paired recount with NumPy and anonymous rows only."""

import argparse
import csv
import json
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
if __name__ == "__main__":
    sys.path.insert(0, str(HERE.parent / "round05"))
from stats5 import interval

METRICS = ("length", "phones", "S", "D", "I", "outside", "mid_S", "mid_D", "mid_I")
FIELDS = {"group", "clip", "method", "carrier", "veto", *METRICS}


def check(rows, spec):
    bank = {}
    for row in rows:
        if set(row) != FIELDS:
            raise ValueError("invalid fields")
        r = {k: (v if k in ("group", "method") else int(v)) for k, v in row.items()}
        g, i, m = r["group"], r["clip"], r["method"]
        if (g, i, m) in bank or min(r[k] for k in METRICS) < 0:
            raise ValueError("duplicate or negative count")
        if not 0 <= r["veto"] <= r["carrier"] <= 1:
            raise ValueError("invalid flags")
        n, q = r["length"], r["phones"]
        if (g == "full" and n < 6) or (g != "full" and n != (0 if g == "bed" else 6)):
            raise ValueError("bad reference size")
        for prefix, p in (("", q), ("mid_", q - r["outside"])):
            s, d, a = [r[prefix + k] for k in ("S", "D", "I")]
            if p != n - d + a or s + d > n or s + d + a > max(p, n) or p < 0:
                raise ValueError("impossible phone counts")
        if g == "full" and (
            r["outside"] or any(r[k] != r["mid_" + k] for k in ("S", "D", "I"))
        ):
            raise ValueError("bad full utterance")
        if g == "bed" and q != r["outside"]:
            raise ValueError("absent insert")
        bank[g, i, m] = r
    groups, methods, count = spec["groups"], spec["methods"], spec["count"]
    if set(bank) != {(g, i, m) for g in groups for i in range(count) for m in methods}:
        raise ValueError("incomplete panel")
    for g in groups:
        for i in range(count):
            base, check, weight, candidate = [bank[g, i, m] for m in methods]

            def same(a, b):
                return all(a[k] == b[k] for k in METRICS)

            for r in (check, weight, candidate):
                if any(r[k] != base[k] for k in ("carrier", "veto", "length")) or (
                    not base["carrier"] and not same(r, base)
                ):
                    raise ValueError("inconsistent routing")
            if base["veto"]:
                if check["phones"] or candidate["phones"]:
                    raise ValueError("output after veto")
            elif not same(check, base) or not same(candidate, weight):
                raise ValueError("inconsistent comparison")
    return bank


def report(rows, spec=None):
    if spec is None:
        spec = json.loads((HERE / "freeze.json").read_text())
    bank = check(rows, spec)
    totals = []
    for group in spec["groups"]:
        for method in spec["methods"]:

            def column(k, m=method, g=group):
                return np.array([bank[g, i, m][k] for i in range(spec["count"])])

            def active(m):
                return (column("phones", m) > column("outside", m)).astype(int)

            def errors(m, prefix=""):
                return sum(column(prefix + k, m) for k in ("S", "D", "I"))

            noise = group == "bed"

            def score(m, noise=noise):
                return (column("phones", m) > 0).astype(int) if noise else errors(m)

            base = "R16"
            n = np.ones(spec["count"], dtype=int) if noise else column("length")
            delta = score(method) - score(base)
            low, high = interval(delta, n, spec["seed"], spec["bootstrap"])
            row = {
                "group": group,
                "method": method,
                "clips": spec["count"],
                **{k: int(column(k).sum()) for k in ("carrier", "veto", *METRICS)},
                "errors": int(errors(method).sum()),
                "mid_errors": int(errors(method, "mid_").sum()),
                "active": int((column("phones") > 0).sum()),
                "inside": int(active(method).sum()),
                "lost": int((active(method) < active(base)).sum()),
                "metric": "response" if noise else "PER",
                "percent": round(float(100 * score(method).sum() / n.sum()), 3),
                "delta_pp": round(float(100 * delta.sum() / n.sum()), 3),
                "low": low,
                "high": high,
                "wins": int((delta < 0).sum()),
                "ties": int((delta == 0).sum()),
                "losses": int((delta > 0).sum()),
            }
            totals.append(row)
    return totals


def passed(totals):
    bank = {(r["group"], r["method"]): r for r in totals}
    b, c = [bank["mixed10", k] for k in ("R16", "R17")]
    a, z = [bank["bed", k] for k in ("R16", "R17")]
    return bool(
        c["high"] < 0
        and c["errors"] * 2 < b["errors"]
        and c["lost"] == 0
        and c["mid_S"] + c["mid_D"] <= b["mid_S"] + b["mid_D"]
        and c["mid_errors"] <= b["mid_errors"]
        and z["high"] < 0
        and 2 * z["phones"] < a["phones"]
        and all(
            bank[g, "R17"]["lost"] == 0
            and bank[g, "R17"]["errors"] <= bank[g, "R16"]["errors"]
            for g in ("full", "quiet", "mixed0")
        )
    )


def read(path):
    with path.open(newline="") as fp:
        return list(csv.DictReader(fp))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("folder", nargs="?", type=Path, default=HERE / "results")
    folder = ap.parse_args().folder
    rows = read(folder / "rows.csv")
    totals = report(rows)
    if [{k: str(v) for k, v in r.items()} for r in totals] != read(
        folder / "totals.csv"
    ):
        raise ValueError("changed totals")
    print(
        len(rows), "paired rows,", len(totals), "summaries. R17 passed", passed(totals)
    )
