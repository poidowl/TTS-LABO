"""Check anonymous paired counts without models or speech."""

import argparse
import csv
from pathlib import Path

import numpy as np
from corrupt import CONTROL
from stats5 import interval, write_csv

HERE = Path(__file__).resolve().parent
VOWELS = ("a", "i", "u", "e", "o")
COUNTS = (
    "trials",
    "low",
    "no_output",
    "vowel_output",
    "emissions",
    "mid_correct",
    "exact",
    "short_enough",
    "probe_correct",
    "probe_vowel",
)


def verify(rows, prior=False):
    n = 102 if prior else 128
    tab = {}
    for r in rows:
        if set(r) != {"clip", "group", "method", "condition", *COUNTS}:
            raise ValueError("missing fields")
        k = r["group"], int(r["clip"]), r["condition"], r["method"]
        g, i, c, m = k
        if g == "artificial":
            if prior or not 0 <= i < len(CONTROL) * 12 or c != CONTROL[i // 12]:
                raise ValueError("wrong control")
        elif (
            g not in (*VOWELS, "other", "pause")
            or c not in ("alone", "padded")
            or not 0 <= i < n
        ):
            raise ValueError("unknown category")
        v = tuple(int(r[s]) for s in COUNTS)
        t, l, e, w, s, h, b, a, p, q = v
        if (
            k in tab
            or m not in ("R13", "short")
            or min(v) < 0
            or t < 1
            or max(l, e, w, h, b, a, p, q) > t
            or s < t - e
            or w + e > t
            or h > w
            or b > w
            or p > q
            or q > a
            or (g not in VOWELS and (h or b or p))
            or (g == "artificial" and t != 1)
            or (c == "padded" and a)
        ):
            raise ValueError("invalid counts")
        tab[k] = v
    expected = {
        (g, i, c, m)
        for g, i, _, _ in tab
        if g != "artificial"
        for c in ("alone", "padded")
        for m in ("R13", "short")
    }
    if not prior:
        expected.update(
            ("artificial", i, CONTROL[i // 12], m)
            for i in range(12 * len(CONTROL))
            for m in ("R13", "short")
        )
    if set(tab) != expected or {
        i for g, i, c, m in expected if g != "artificial"
    } != set(range(n)):
        raise ValueError("missing pairs")
    for g, i, c, m in sorted(tab):
        if m == "short":
            continue
        v = tab[g, i, c, m]
        u = tab[g, i, c, "short"]
        added = v[2] - u[2]
        if (
            u[:2] != v[:2]
            or u[7:] != v[7:]
            or u[3] != v[3] + added
            or u[4] != v[4] + added
            or not 0 <= added <= min(v[1], v[7], v[9])
            or not 0 <= u[5] - v[5] <= min(added, v[8])
            or u[6] - v[6] != u[5] - v[5]
            or (
                g != "artificial"
                and tab[g, i, "alone", m][0] != tab[g, i, "padded", m][0]
            )
        ):
            raise ValueError("changed an existing prediction")
    return tab


def table(tab):
    out = []
    for group in ("vowels", *VOWELS, "other", "pause", "artificial"):
        for cond in ("noise",) if group == "artificial" else ("alone", "padded"):
            for m in ("R13", "short"):
                v = [
                    r
                    for (g, _, c, method), r in tab.items()
                    if (g in VOWELS if group == "vowels" else g == group)
                    and method == m
                    and (c == cond or g == "artificial")
                ]
                if not v and group == "artificial":
                    continue
                total = np.asarray(v, dtype=np.int64).sum(0)
                out.append(
                    {
                        "group": group,
                        "condition": cond,
                        "method": m,
                        **dict(zip(COUNTS, total.tolist(), strict=True)),
                    }
                )
    return out


def verdict(tab):
    ids = sorted({i for g, i, c, m in tab if g != "artificial"})
    data = np.zeros((len(ids), 4), dtype=int)
    for (g, i, c, m), v in tab.items():
        if c != "alone" or m != "R13":
            continue
        new = tab[g, i, c, "short"]
        if g in VOWELS:
            data[i, 0] += v[0]
            data[i, 1] += new[6] - v[6]
        elif g == "other":
            data[i, 2] += v[0]
            data[i, 3] += new[3] - v[3]
    other = data[:, 3].sum() / data[:, 2].sum()
    gain = interval(data[:, 1], data[:, 0], 122918, 20000)
    adds = sum(
        tab[g, i, c, "short"][4] - v[4]
        for (g, i, c, m), v in tab.items()
        if g in ("pause", "artificial") and m == "R13"
    )
    return {
        "gain_pp": gain,
        "new_vowel_on_other": float(other),
        "extra_on_pause_or_control": int(adds),
        "probe_pass": bool(gain[0] > 0 and adds == 0 and other <= 0.02),
    }


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("folder", type=Path, nargs="?", default=HERE / "results")
    ap.add_argument("--write", action="store_true")
    opt = ap.parse_args()
    for name in ("previous", "new"):
        with (opt.folder / (name + ".csv")).open(newline="") as f:
            tab = verify(csv.DictReader(f), name == "previous")
        result = table(tab)
        path = opt.folder / (name + "-totals.csv")
        if opt.write:
            write_csv(path, result)
        with path.open(newline="") as f:
            if list(csv.DictReader(f)) != [
                {k: str(v) for k, v in r.items()} for r in result
            ]:
                raise ValueError("aggregate mismatch")
        print(name, verdict(tab))
