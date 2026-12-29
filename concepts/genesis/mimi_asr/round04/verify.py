"""Recount numeric R4 records without models or third-party packages."""

import csv
from pathlib import Path

ROOT = Path(__file__).resolve().parent / "results"
OLD = ("j3", "cv3", "v3")


def read(name):
    with (ROOT / name).open(encoding="utf-8", newline="") as src:
        return list(csv.DictReader(src))


def check(prefix):
    paired = read(prefix + "paired.csv")
    totals = read(prefix + "totals.csv")
    seen = set()
    for row in paired:
        key = row["method"], row["group"], row["clip"]
        assert key not in seen
        seen.add(key)
        for k in ("clip", "length", "errors", "S", "D", "I", "matches"):
            row[k] = int(row[k])
            assert row[k] >= 0
        assert row["errors"] == row["S"] + row["D"] + row["I"]
        assert row["matches"] == row["length"] - row["S"] - row["D"]
    assert len(paired) == (648 if prefix else 792)
    assert len(totals) == (18 if prefix else 20)
    actual = {(r["method"], r["group"]) for r in paired}
    assert actual == {
        (r["method"], r["group"]) for r in totals if r["group"] != "old72"
    }
    for rec in totals:
        groups = OLD if rec["group"] == "old72" else [rec["group"]]

        def collect(k):
            return {
                (r["group"], r["clip"]): r
                for r in paired
                if r["group"] in groups and r["method"] == k
            }

        cur, base = collect(rec["method"]), collect("R3")
        expected = {(g, i) for g in groups for i in range(24 if g in OLD else 72)}
        assert cur.keys() == base.keys() == expected
        assert all(cur[k]["length"] == base[k]["length"] for k in cur)
        for key in ("length", "errors", "S", "D", "I", "matches"):
            assert sum(r[key] for r in cur.values()) == int(rec[key]), (rec, key)
        for key, col in [("PER", "errors"), ("match_percent", "matches")]:
            assert round(100 * int(rec[col]) / int(rec["length"]), 3) == float(rec[key])
        diff = [r["errors"] - base[k]["errors"] for k, r in cur.items()]
        assert [sum(x < 0 for x in diff), diff.count(0), sum(x > 0 for x in diff)] == [
            int(rec[k]) for k in ("wins", "ties", "losses")
        ]
    return {(r["method"], r["group"], r["clip"]): r for r in paired}


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run with assertions enabled")
    a, b = check(""), check("hits-")
    common = a.keys() & b.keys()
    assert len(common) == 288 and all(a[k] == b[k] for k in common)
    print(f"R4 verified {len(a) + len(b)} rows, {len(common)} repeated measurements.")
