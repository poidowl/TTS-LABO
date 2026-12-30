"""Secondary checks computed from paired counts alone. No transcript or audio."""

import argparse
from collections import defaultdict
from pathlib import Path

import numpy as np

from results import (
    HERE,
    ROOT,
    SCRIPTS,
    SIZES,
    checked_rows,
    confirm,
    interval,
    read_counts,
    read_csv,
)

MAIN = ("fleurs", "jsut", "original", "mixed")
METHODS = ("R13", *SCRIPTS)


def validate(ok, reason):
    if not ok:
        raise ValueError(reason)


def by_key(rows):
    return {(r["group"], r["clip"], r["method"]): r for r in rows}


def noise(data):
    """Differences use the same recording, with and without the added noise."""
    n = np.array([data["original", i, "R13"]["N"] for i in range(SIZES["original"])])
    changes = {}
    for m in METHODS:
        pairs = [(data["original", i, m], data["mixed", i, m]) for i in range(len(n))]
        validate(
            all(
                a["N"] == b["N"] == size for (a, b), size in zip(pairs, n, strict=True)
            ),
            "unpaired noise reference",
        )
        changes[m] = np.array([b["E"] - a["E"] for a, b in pairs])
    for m, x in changes.items():
        diff = changes["R13"] - x
        lo, hi = interval(x, n, 123030, 20000)
        dlo, dhi = interval(diff, n, 123030, 20000)
        yield {
            "method": m,
            "clips": len(x),
            "N": int(n.sum()),
            "extra_edits": int(x.sum()),
            "worse": int((x > 0).sum()),
            "ties": int((x == 0).sum()),
            "better": int((x < 0).sum()),
            "change_pp": round(float(100 * x.sum() / n.sum()), 3),
            "low": lo,
            "high": hi,
            "change_gap_pp": round(float(100 * diff.sum() / n.sum()), 3),
            "gap_low": dlo,
            "gap_high": dhi,
        }


def kinds(data):
    """Each source was paired with exactly one noise. No cross-noise matching."""
    tags = {
        int(r["clip"]): r["kind"]
        for r in read_csv(ROOT / "round13/results/paired.csv")
        if r["group"] == "mixed" and r["method"] == "R13"
    }
    validate(sorted(tags) == list(range(SIZES["mixed"])), "bad noise keys")
    for tag in sorted(set(tags.values())):
        ids = [i for i, v in tags.items() if v == tag]
        validate(len(ids) == 28, "unexpected assignment")
        for m in METHODS:
            pairs = [(data["original", i, m], data["mixed", i, m]) for i in ids]
            n = sum(a["N"] for a, _ in pairs)
            changes = {
                "extra_" + k: sum(b[k] - a[k] for a, b in pairs)
                for k in ("S", "D", "I", "E")
            }
            yield dict(
                noise=tag,
                method=m,
                clips=len(ids),
                N=n,
                **changes,
                change_pp=round(100 * changes["extra_E"] / n, 3),
            )


def kana(data, switch):
    keys = [(g, i) for g in MAIN for i in range(SIZES[g])]
    validate(
        [(r["group"], int(r["clip"])) for r in switch] == keys, "script switch order"
    )
    sums = defaultdict(lambda: defaultdict(int))
    for (g, i), r in zip(keys, switch, strict=True):
        k = data[g, i, "ja-Kana"]
        h = data[g, i, "ja-Hira"]
        a, b, same = int(r["K_as_H"]), int(r["H_as_K"]), int(r["identical"])
        validate(
            same in [0, 1] and min(a, b) >= 0 and k["N"] == h["N"] == int(r["N"]),
            "script switch counts",
        )
        for subset in ["all", "same"] if same else ["all"]:
            d = sums[g, subset]
            d["clips"] += 1
            d["N"] += k["N"]
            d["K"] += k["E"]
            d["K_as_H"] += a
            d["H"] += h["E"]
            d["H_as_K"] += b
    for g in MAIN:
        for subset in ("all", "same"):
            yield dict(group=g, subset=subset, **sums[g, subset])


def positions(data, pron):
    keys = [
        (i, b, m)
        for i in range(SIZES["jsut"])
        for b in ("label", "script")
        for m in METHODS
    ]
    validate(
        [(int(r["clip"]), r["basis"], r["method"]) for r in pron] == keys,
        "position order",
    )
    sums = defaultdict(lambda: defaultdict(int))
    lengths = {}
    for (i, b, m), r in zip(keys, pron, strict=True):
        n, h, t = [int(r[k]) for k in ("positions", "hit", "tie")]
        a, c = data["jsut", i, m], data["script", i, m]
        validate(a["hyp"] == c["hyp"], "JSUT hypotheses changed")
        validate(
            lengths.setdefault((i, b), n) == n and n <= (a if b == "label" else c)["N"],
            "position count differs",
        )
        validate(min(n, h, t) >= 0 and h + t <= n, "invalid hits or ties")
        d = sums[b, m]
        d["clips"] += int(n > 0)
        d["positions"] += n
        d["hit"] += h
        d["tie"] += t
    for (basis, m), d in sums.items():
        yield dict(basis=basis, method=m, **d)


def diagnostics(folder, rows, write=False):
    data = by_key(rows)
    for name, summary in [
        ("noise", noise(data)),
        ("noise-kinds", kinds(data)),
        ("kana", kana(data, read_csv(folder / "script-switch.csv"))),
        ("positions", positions(data, read_csv(folder / "pronunciation.csv"))),
    ]:
        path = folder / (name + ".csv")
        items = list(summary)
        if write:
            from stats5 import write_csv

            write_csv(path, items)
        else:
            confirm(items, path)
        print(name, len(items), "rows")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("folder", type=Path, nargs="?", default=HERE)
    p = ap.parse_args()
    diagnostics(p.folder, checked_rows(read_counts(p.folder / "edits.csv")))
