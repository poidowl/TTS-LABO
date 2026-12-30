"""Recount both scores without audio or models. Pure Python."""

import argparse
import csv
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
METHODS = ("R13", "R16", "Whisper", "Whisper_retry", "HuBERT")
BASES = ("label", "script")
FIELDS = {"clip", "label", "script", "phones", "between"} | {
    b + "_" + k
    for k in ("S", "D", "I", "positions", "ambiguous", "hit", "tie")
    for b in BASES
}


def checked(rows):
    bank = {}
    for row in rows:
        if row.keys() != FIELDS | {"method"}:
            raise ValueError("wrong columns")
        r = {k: int(row[k]) for k in FIELDS}
        key = r["clip"], row["method"]
        if min(r.values()) < 0 or key in bank:
            raise ValueError("negative count or duplicate")
        a, b, dist = r["label"], r["script"], r["between"]
        if min(a, b) < 1 or not abs(a - b) <= dist <= max(a, b):
            raise ValueError("invalid reference distance")
        for basis in BASES:
            s, d, i = [r[basis + "_" + k] for k in "SDI"]
            if (
                r[basis] < s + d
                or r[basis] - d + i != r["phones"]
                or s + d + i > max(r[basis], r["phones"])
            ):
                raise ValueError("impossible edit counts")
            n, t, h, u = [
                r[basis + "_" + k] for k in ("positions", "ambiguous", "hit", "tie")
            ]
            if (
                h + u > n
                or n > dist
                or n + t > r[basis]
                or n - h - u > s + d
                or h > r[basis] - s - d
                or (not dist and t)
            ):
                raise ValueError("invalid overlap count")
            r[basis + "_E"] = s + d + i
        if (
            not abs(r["label_E"] - r["script_E"])
            <= dist
            <= r["label_E"] + r["script_E"]
        ):
            raise ValueError("violated distance bound")
        bank[key] = r
    if bank.keys() != {(i, m) for m in METHODS for i in range(128)}:
        raise ValueError("incomplete series")
    for i in range(128):
        if (
            len(
                {
                    (
                        r["label"],
                        r["script"],
                        r["between"],
                        r["label_positions"],
                        r["script_positions"],
                        r["label_ambiguous"],
                        r["script_ambiguous"],
                    )
                    for r in (bank[i, m] for m in METHODS)
                }
            )
            > 1
        ):
            raise ValueError("reference mismatch")
        if bank[i, "R16"]["phones"] and bank[i, "R16"] != bank[i, "R13"]:
            raise ValueError("R16 mismatch")
    return bank


def sign(a, b):
    return int(a > b) - int(a < b)


def verify(rows):
    bank = checked(rows)
    out = []
    for group in ("all", "different"):
        ids = [i for i in range(128) if group == "all" or bank[i, "R13"]["between"]]
        if not ids:
            raise ValueError("no different readings")
        for method in METHODS:
            ts = [bank[i, method] for i in ids]
            edges = Counter(sign(t["label_E"], t["script_E"]) for t in ts)
            agg = {
                k: sum(t[k] for t in ts)
                for k in ("label", "script", "between", "label_E", "script_E")
            }
            for basis in BASES:
                for key in ("positions", "ambiguous", "hit", "tie"):
                    col = basis + "_" + key
                    agg[col] = sum(t[col] for t in ts)

            def outcomes(basis, method=method, ids=ids):
                k = basis + "_E"
                return [sign(bank[i, "R13"][k], bank[i, method][k]) for i in ids]

            x, y = [outcomes(b) for b in BASES]
            out.append(
                {
                    "group": group,
                    "method": method,
                    "clips": len(ids),
                    **agg,
                    "label_PER": round(100 * agg["label_E"] / agg["label"], 3),
                    "script_PER": round(100 * agg["script_E"] / agg["script"], 3),
                    "near_label": edges[-1],
                    "equal": edges[0],
                    "near_script": edges[1],
                    "label_R13_wins": x.count(-1),
                    "label_R13_ties": x.count(0),
                    "script_R13_wins": y.count(-1),
                    "script_R13_ties": y.count(0),
                    "changed_verdict": sum(a != b for a, b in zip(x, y, strict=True)),
                    "strict_flip": sum(a * b < 0 for a, b in zip(x, y, strict=True)),
                }
            )
    return out


def read(path):
    with path.open(newline="") as fp:
        return list(csv.DictReader(fp))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("folder", nargs="?", type=Path, default=HERE)
    target = ap.parse_args().folder
    rows = verify(read(target / "dual.csv"))
    if [{k: str(v) for k, v in r.items()} for r in rows] != read(
        target / "dual-totals.csv"
    ):
        raise ValueError("summary mismatch")
    print(len(rows), "reference sensitivity summaries verified")
