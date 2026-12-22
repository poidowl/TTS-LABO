"""List repeated estimated phone strings without using the acoustic result for selection."""

import argparse
import os
from collections import defaultdict
from itertools import combinations
from pathlib import Path

import numpy as np
from algebra import UNVOICED
from io_local import fresh, read, save
from learn import phrases
from measure import reopen


def pairs(splits, minimum):
    """Maximal matches between two positions. Never cross a gap or overlap within a run."""
    if minimum < 2:
        raise ValueError("Specify at least two symbols")
    positions = defaultdict(list)
    for name, d in splits.items():
        for i, run in enumerate(phrases(d["events"])):
            phones = tuple(e["symbol"] for e in run)
            for j in range(len(run) + 1 - minimum):
                positions[phones[j : j + minimum]].append((name, i, j, run, phones))
    for items in positions.values():
        for left, right in combinations(items, 2):
            x, i, u, r, a = left
            y, j, v, s, b = right
            limit = v - u if x == y and i == j else max(len(a), len(b))
            if limit < minimum:
                continue
            k = minimum
            while k < limit and u + k < len(a) and v + k < len(b) and a[u + k] == b[v + k]:
                k += 1
            if k < limit and u and v and a[u - 1] == b[v - 1]:
                continue
            yield f"{x}/{i}/{u}", f"{y}/{j}/{v}", r[u : u + k], s[v : v + k]


def profile(d, e):
    q = slice(e["lo"], e["hi"])
    p = d["pitch"][q]
    z = p[np.isfinite(p)]
    return dict(
        lo=e["lo"],
        hi=e["hi"],
        trust=e["trust"],
        paired=e["mate"] is not None,
        ms=(e["hi"] - e["lo"]) * 10,
        n=len(z),
        st=float(np.median(z)) if len(z) else None,
        level_db=float(np.median(d["db"][q])),
    )


def compare(d1, d2, r, s):
    rows = []
    for a, b in zip(r, s, strict=True):
        if a["symbol"] != b["symbol"]:
            raise ValueError("Unequal labels")
        p, q = profile(d1, a), profile(d2, b)
        use = a["symbol"] not in UNVOICED and min(p["n"], q["n"]) > 0
        rows.append(
            dict(
                symbol=a["symbol"],
                a=p,
                b=q,
                step=p["st"] - q["st"] if use else None,
                ms=p["ms"] - q["ms"],
                level_db=p["level_db"] - q["level_db"],
            )
        )

    def measure(frames, trust):
        v = np.array(
            [
                e["step"]
                for e in rows
                if e["step"] is not None
                and all(
                    (
                        e[z]["n"] >= frames
                        and (not trust or (e[z]["paired"] and e[z]["trust"] >= 0.5))
                    )
                    for z in ("a", "b")
                )
            ]
        )
        if not len(v):
            return dict(n=0)
        m = float(np.median(v))
        return dict(
            n=len(v), median=m, spread=float(np.ptp(v)), remaining=float(np.mean(abs(v - m)))
        )

    return dict(
        n=len(rows),
        labels=[r["symbol"] for r in rows],
        one=measure(1, False),
        three=measure(3, False),
        paired=measure(3, True),
        details=rows,
    )


def survey(root, minimum=6):
    splits = {
        k: reopen(root / k) for k in ("train", "holdout") if (root / k / "events.json").is_file()
    }
    if not splits:
        raise ValueError("No measurements found")
    offsets = {k: read(root / k / "interval.json")["start"] for k in splits}
    records = []
    for a, b, r, s in pairs(splits, minimum):
        rec = compare(splits[a.split("/")[0]], splits[b.split("/")[0]], r, s)
        records.append(dict(a=a, b=b, **rec))
    records.sort(key=lambda q: -q["n"])
    return dict(exploratory=True, origins_48k=offsets, minimum=minimum, pairs=records)


def main():
    os.umask(0o077)
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("study", type=Path)
    cli.add_argument("out", type=Path)
    cli.add_argument("--minimum", type=int, default=6)
    opt = cli.parse_args()
    results = survey(opt.study, opt.minimum)
    save(fresh(opt.out) / "pairs.json", results)
    for r in results["pairs"]:
        print(r["a"], r["b"], r["n"], " ".join(r["labels"]))


if __name__ == "__main__":
    main()
