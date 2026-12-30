"""Recount the follow-up diagnostics from public counts only."""

import argparse
from collections import defaultdict
from pathlib import Path

import verify18 as v

METHODS = ("base", "wide", "open", "free", "duration")
COUNTS = ("N", "hyp", "S", "D", "I", "E")


def counts(r):
    n, h, s, d, i, e = (int(r[k]) for k in COUNTS)
    v.check(
        min(n, h, s, d, i, e) >= 0
        and n - d + i == h
        and s + d + i == e
        and s + d <= n
        and e <= max(n, h),
        "bad edits",
    )
    return n, h, s, d, i, e


def whole(folder):
    scenes = v.validate(v.read(folder / "rows.csv"))
    selected = {
        i for i in range(v.SPEC["panels"]["cv"]) if scenes["cv", i, "R18"][0][1]
    }
    keys = {("whole", j, m) for j in range(56) for m in ("R17", "R18", "ja-Kana")} | {
        ("crop", j, "R17") for j in selected
    }
    seen = {}
    for r in v.read(folder / "whole.csv"):
        g, i, m = key = r["group"], int(r["clip"]), r["method"]
        v.check(key in keys and key not in seen, "missing or duplicate whole row")
        seen[key] = c = counts(r)
        v.check(int(r["answered_scene"]) == int(i in selected), "mismatched subgroup")
        old = scenes["cv", i, "ja-Kana" if m == "ja-Kana" else "R18"][0]
        v.check(c[0] == old[0], "mismatched references")
        v.check(r["same_as_scene"] in ("0", "1"), "invalid comparison")
        if r["same_as_scene"] == "1":
            v.check(c == old, "different scene edits")
        if g == "crop":
            v.check(r["same_as_scene"] == "1", "crop replay changed")
    v.check(set(seen) == keys, "incomplete whole")
    for m in ("R17", "R18", "ja-Kana"):
        for sel in (range(56), selected):
            sums = [sum(seen["whole", i, m][j] for i in sel) for j in (0, 2, 3, 4, 5)]
            print(m, len(sel), *sums)
    return sum(seen["whole", i, "R18"][0] for i in selected)


def omissions(folder, ncv):
    keys = ("n", "drop", "other_drop", "missed", "reverse", "tiny_hit", "own_hit")
    by = defaultdict(dict)
    for r in v.read(folder / "omissions.csv"):
        k, axis, name = r["group"], r["axis"], r["value"]
        v.check(name not in by[k, axis], "duplicate count")
        vals = tuple(int(r[x]) for x in keys)
        n, d, o, m, a, h, x = vals
        v.check(
            min(vals) >= 0
            and n >= d + x
            and n >= o + h
            and m <= min(h, d)
            and a <= min(x, o),
            "bad phone counts",
        )
        by[k, axis][name] = vals
    for k, n in (("whole", ncv), ("jsut", 6102), ("fleurs", 36615)):
        total = by[k, "all"]["all"]
        print(k, dict(zip(keys, total, strict=True)))
        v.check(total[0] == n, "bad denominator")
        for axis in ("phone", "region", *(("ms", "ms_phone") if k == "jsut" else ())):
            current = by[k, axis]
            v.check(
                tuple(map(sum, zip(*current.values(), strict=True))) == total,
                "inconsistent totals",
            )
        print("N + cl", sum(by[k, "phone"][s][3] for s in ("N", "cl")))
    length = v.read(folder / "length.csv")
    for control in ("phone", "phone_clip"):
        subset = [r for r in length if r["control"] == control]
        v.check(
            len(subset) == 3 and {r["ms"] for r in subset} == set(by["jsut", "ms"]),
            "bad buckets",
        )
        for r in subset:
            tag = r["ms"]
            n, _, _, m, *_ = by["jsut", "ms"][tag]
            v.check((int(r["n"]), int(r["observed"])) == (n, m), "length mismatch")
            if control == "phone":
                expected = 0
                for key, values in by["jsut", "ms_phone"].items():
                    label, s = key.split("_", 1)
                    if label == tag:
                        ph = by["jsut", "phone"][s]
                        expected += values[0] * ph[3] / ph[0]
                v.check(
                    abs(expected - float(r["expected"])) <= 0.000501, "expected length"
                )
        v.check(
            abs(sum(float(r["expected"]) for r in subset) - by["jsut", "all"]["all"][3])
            <= 0.002,
            "length total",
        )
    return by["jsut", "all"]["all"][3]


def search(folder, target):
    data = defaultdict(dict)
    base = {
        int(r["clip"]): counts(r)
        for r in v.read(v.ROOT / "baselines/tinyasr/edits.csv")
        if r["group"] == "jsut" and r["method"] == "R13"
    }
    for r in v.read(folder / "search.csv"):
        i, m = int(r["clip"]), r["method"]
        v.check(
            i in base and m in METHODS and i not in data[m],
            "duplicate or invalid replay",
        )
        c = counts(r)
        v.check(c[0] == base[i][0] and (m != "base" or c == base[i]), "replay drift")
        v.check(
            r["changed"] in ("0", "1") and (r["changed"] == "1" or c == base[i]),
            "change drift",
        )
        a, b, s, l = (int(r[k]) for k in ("wanted", "rescued", "still", "lost"))
        v.check(
            min(a, b, s, l) >= 0 and b + s <= a <= base[i][3] and l <= c[0],
            "bad rescues",
        )
        for tag in ("lt40", "special"):
            v.check(
                0 <= int(r[tag + "_rescued"]) <= int(r[tag + "_wanted"]) <= a
                and int(r[tag + "_rescued"]) <= b,
                "subset",
            )
        data[m][i] = r
    for m in METHODS:
        v.check(set(data[m]) == set(base), "incomplete search")
        for i, r in data[m].items():
            v.check(
                all(
                    r[k] == data["base"][i][k]
                    for k in ("wanted", "lt40_wanted", "special_wanted")
                ),
                "mismatched targets",
            )
        sums = {
            k: sum(int(r[k]) for r in data[m].values())
            for k in data[m][0]
            if k not in ("group", "method", "clip")
        }
        v.check(sums["wanted"] == target, "target count")
        print(m, sums)


def frames(folder, target):
    rows = v.read(folder / "frames.csv")
    times = ("lt40", "40to79", "ge80")
    actual = {(int(r["extra_ms"]), r["length"], r["outcome"]): r for r in rows}
    v.check(len(rows) == len(actual) == 16, "wrong frame rows")
    buckets = {
        r["ms"]: int(r["observed"])
        for r in v.read(folder / "length.csv")
        if r["control"] == "phone"
    }
    for t in (0, 20):
        for kind in ("drop", "hit"):
            total = actual[t, "all", kind]
            for key in list(total)[3:]:
                v.check(
                    sum(int(actual[t, b, kind][key]) for b in times) == int(total[key]),
                    "wrong frame total",
                )
            for tag in (*times, "all"):
                r = actual[t, tag, kind]
                n = int(r["n"])
                m = int(r["measured"])
                v.check(
                    0 <= m <= n and n == int(actual[0, tag, kind]["n"]), "bad coverage"
                )
                if kind == "drop":
                    v.check(
                        n == (target if tag == "all" else buckets[tag]), "drop mismatch"
                    )
                for stage in ("main", "posterior", "final"):
                    x, y, z = [int(r[stage + str(k)]) for k in (1, 3, 5)]
                    v.check(0 <= x <= y <= z <= m, "bad rank")
                    for k in (1, 3, 5):
                        col = stage + str(k)
                        v.check(
                            int(r[col]) >= int(actual[0, tag, kind][col]),
                            "rank decreased with a wider window",
                        )
                v.check(
                    sum(int(r[key]) for key in ("same", "flank", "pause_only")) <= m,
                    "inconsistent local assignment",
                )
            print(
                "frames",
                t,
                kind,
                {
                    k: v
                    for k, v in total.items()
                    if k in ("n", "flank", "main3", "posterior3", "final3")
                },
            )


def main(folder):
    n = whole(folder)
    t = omissions(folder, n)
    search(folder, t)
    frames(folder, t)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("folder", type=Path, nargs="?", default=v.HERE / "results")
    main(ap.parse_args().folder)
