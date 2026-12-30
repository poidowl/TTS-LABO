"""Verify anonymous paired errors and recompute intervals without audio or models."""

import argparse
import csv
import hashlib
import json
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT / "round05"))
from stats5 import interval, write_csv

SPEC = json.loads((HERE / "freeze.json").read_text())
NO_SPEECH = {"ambient", "bed", "artificial"}
COUNTS = ("N", "hyp", "S", "D", "I", "E")
KEYS = {"group", "clip", "method", "guard", "decision", *COUNTS}


def read(path):
    with path.open(newline="", encoding="utf8") as inp:
        return list(csv.DictReader(inp))


def check(ok, msg):
    if not ok:
        raise ValueError(msg)


def validate(rows):
    by = {}
    for r in rows:
        check(set(r) == KEYS, "fields")
        g, i, k = r["group"], int(r["clip"]), r["method"]
        check(
            g in SPEC["panels"] and 0 <= i < SPEC["panels"][g] and k in SPEC["methods"],
            "key",
        )
        check((g, i, k) not in by, "duplicate")
        n, h, s, d, a, e = values = tuple(int(r[k]) for k in COUNTS)
        check(
            min(values) >= 0
            and n - d + a == h
            and s + d + a == e
            and s + d <= n
            and e <= max(h, n),
            "edits",
        )
        check(n == 0 if g in NO_SPEECH else (n > 0 if g == "cv" else n == 6), "length")
        by[g, i, k] = (values, r["guard"], r["decision"])
    check(len(by) == len(SPEC["methods"]) * sum(SPEC["panels"].values()), "missing")
    for g, size in SPEC["panels"].items():
        for i in range(size):
            group = [by[g, i, k] for k in SPEC["methods"]]
            check(
                len({(v[0], reason, action) for v, reason, action in group}) == 1,
                "mismatched conditions",
            )
            old, local, new, _ = [v for v, _, _ in group]
            _, reason, action = group[0]
            check(action in ("absent", "accept", "decline"), "unknown decision")
            check(action == "absent" or (reason == "low" and old[1] == 0), "veto")
            check(action != "absent" or local == old, "absent")
            check(new == (local if action == "accept" else old), "switch")
    for r in read(ROOT / "baselines/tinyasr/edits.csv"):
        if r["group"] == "quiet":
            k = ("development", int(r["clip"]), r["method"])
            check(by[k][0] == tuple(int(r[v]) for v in COUNTS), "development replay")
    return by


def report(rows):
    by = validate(rows)
    out = []
    for g, n in SPEC["panels"].items():
        vals = {
            m: np.asarray([by[g, i, m][0] for i in range(n)]) for m in SPEC["methods"]
        }
        ref = vals["R17"]
        silent = g in NO_SPEECH
        den = np.ones(n, dtype=int) if silent else ref[:, 0]

        def metric(v, silent=silent):
            return (v[:, 1] > 0).astype(int) if silent else v[:, -1]

        for m, v in vals.items():
            delta = metric(v) - metric(ref)
            lo, hi = interval(delta, den, SPEC["seed"], SPEC["bootstrap"])
            out.append(
                {
                    "group": g,
                    "method": m,
                    "clips": n,
                    **{name: int(x) for name, x in zip(COUNTS, v.sum(0), strict=True)},
                    "empty": int((v[:, 1] == 0).sum()),
                    "new_outputs": int(((v[:, 1] != 0) & (ref[:, 1] == 0)).sum()),
                    "metric": "response" if silent else "PER",
                    "percent": round(float(100 * metric(v).sum() / den.sum()), 3),
                    "delta_pp": round(float(100 * delta.sum() / den.sum()), 3),
                    "low": lo,
                    "high": hi,
                    "wins": int((delta < 0).sum()),
                    "ties": int((delta == 0).sum()),
                    "losses": int((delta > 0).sum()),
                }
            )
    return out


def check_padding(folder, rows):
    pad = read(folder / "padding.csv")
    check([int(r["seconds"]) for r in pad] == [1, 2, 3, 5, 8], "durations")
    for r in pad:
        vals = {k: int(v) for k, v in r.items()}
        check(
            min(vals.values()) >= 0
            and vals["clips"]
            == sum(
                vals[k] for k in ("pass", "retry", "low", "speech_veto", "carrier_veto")
            )
            == 64,
            "padding",
        )
        check(
            vals["low"] + vals["retry"] <= vals["initial_low"] <= 64
            and vals["relieved"]
            <= min(int(pad[3]["low"]), vals["pass"] + vals["retry"]),
            "padding transitions",
        )
    dev = [r for r in rows if r["group"] == "development" and r["method"] == "R17"]
    for k in ("pass", "low", "retry"):
        check(sum(r["guard"] == k for r in dev) == int(pad[3][k]), "development guard")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("folder", nargs="?", type=Path, default=HERE / "results")
    cli.add_argument("--write", action="store_true")
    args = cli.parse_args()
    for path, expected in SPEC["files"].items():
        check(
            hashlib.sha256((ROOT / path).read_bytes()).hexdigest() == expected,
            "protocol changed " + path,
        )
    rows = read(args.folder / "rows.csv")
    totals = report(rows)
    check_padding(args.folder, rows)
    path = args.folder / "totals.csv"
    if args.write:
        write_csv(path, totals)
    check(
        read(path) == [{k: str(x) for k, x in row.items()} for row in totals], "totals"
    )
    print(
        len(rows),
        "rows,",
        len(totals),
        "summaries. Primary",
        SPEC["primary"],
        SPEC["comparison"],
    )


if __name__ == "__main__":
    main()
