"""Compare like-for-like JSUT reference joins and kana renderings. Aggregate only."""

import sys, json, subprocess, csv, tempfile
from pathlib import Path
import os
from collections import Counter
from mimi_phones.kana import reading
from audit import example, mel
import vane
import numpy as np


def align(a, b):
    def distance(a, b):
        m = [list(range(len(b) + 1))]
        for i, x in enumerate(a, 1):
            v = [i]
            r = m[-1]
            for j, y in enumerate(b, 1):
                v.append(min(v[-1] + 1, r[j] + 1, r[j - 1] + (x != y)))
            m.append(v)
        return m

    f = distance(a, b)
    g = distance(a[::-1], b[::-1])
    n, m = len(a), len(b)
    total = f[-1][-1]
    result = []
    for i, x in enumerate(a):
        candidates = [
            j
            for j, y in enumerate(b)
            if f[i][j] + (x != y) + g[n - i - 1][m - j - 1] == total
        ]
        deletion = any(f[i][j] + 1 + g[n - i - 1][m - j] == total for j in range(m + 1))
        if len(candidates) == 1 and not deletion and b[candidates[0]] == x:
            result.append(candidates[0])
        else:
            result.append(-1)
    return result


def norm(p):
    if p in ("I", "U"):
        return p.lower()
    if p in ("sil", "pau"):
        return "_"
    return p


def heard(lab):
    row = []
    for line in lab.read_text().splitlines():
        a, b, x = line.split()
        row.append(
            (
                norm(x.split("-", 1)[1].split("+", 1)[0]),
                round(int(a) / 1e5),
                round(int(b) / 1e5),
            )
        )
    return row


def compare(source, genesis, table):
    source = Path(source)
    counter = Counter()
    for k in range(199, 223):
        clip = source / f"BASIC5000_{k:04d}.wav"
        raw = heard(clip.with_suffix(".lab"))
        text = reading([x for x, s, e in raw])
        if "�" in text:
            counter["unknown_reading"] += 1
            continue
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "rendered"
            subprocess.run(
                [
                    "node",
                    str(Path(__file__).with_name("speak.mjs")),
                    genesis,
                    str(out),
                    text,
                ],
                check=True,
            )
            syn, ev = example(out)
        a = vane.trajectory(mel(clip))
        b = vane.trajectory(syn)
        allD = [float(np.nanmean(m[:, 2])) for m in (a, b)]
        raw = [t for t in raw if t[0] != "_"]
        ev = [(norm(x), s, e) for x, s, e in ev if x != "_"]
        match = align([p for p, s, t in raw], [p for p, s, t in ev])
        values = []
        vowels = []
        for i, j in enumerate(match[:-1]):
            if j < 0 or match[i + 1] != j + 1:
                continue
            if raw[i][2] != raw[i + 1][1] or ev[j][2] != ev[j + 1][1]:
                continue
            key = raw[i][0] + "|" + raw[i + 1][0]
            if key not in table["pairs"]:
                continue
            u, w = a[raw[i][2]], b[ev[j][2]]
            counter["joins"] += 1
            if not np.isfinite([u, w]).all():
                continue
            if raw[i + 1][0] in list("aiueo") and raw[i][0] not in list("aiueo") + [
                "cl",
                "N",
            ]:
                _, al, ah = raw[i + 1]
                _, bl, bh = ev[j + 1]
                am, bm = a[(al + ah) // 2, 2], b[(bl + bh) // 2, 2]
                if min(ah - al, bh - bl) >= 8 and np.isfinite([am, bm]).all():
                    vowels.append([u[2], am, w[2], bm])
            values.append([u[2], w[2], table["pairs"][key]["meanD"][2]])
        if not values:
            continue
        x, y, z = np.array(values).T
        midmeans = np.array(vowels).mean(0).tolist() if vowels else [np.nan] * 4
        yield [
            k - 199,
            len(x),
            sum(y < x),
            sum(y < z),
            *map(
                float,
                [
                    x.mean(),
                    y.mean(),
                    z.mean(),
                    np.mean(abs(z - x)),
                    np.mean(abs(z - y)),
                ],
            ),
            *allD,
            len(vowels),
            *midmeans,
        ]
    print(dict(counter))


if __name__ == "__main__":
    p = Path(os.environ["VANE_WORK"]).resolve(strict=True)
    rows = list(
        compare(sys.argv[1], sys.argv[2], vane.read_table(p / "voice.vane.json"))
    )
    with open(p / "speech.csv", "w") as f:
        w = csv.writer(f)
        w.writerow(
            "index count synth_lt_recorded synth_lt_table recorded_D synth_D table_D recorded_MAE synth_MAE recorded_all synth_all cv_count recorded_boundary recorded_mid synth_boundary synth_mid".split()
        )
        w.writerows(rows)
    v = np.asarray(rows)
    print(
        len(rows),
        v[:, 1:4].sum(0),
        np.average(v[:, 4:9], axis=0, weights=v[:, 1]),
        "lower per clip",
        sum(v[:, 4] > v[:, 5]),
    )
    print("all frames per clip", v[:, 9:11].mean(0), sum(v[:, 9] > v[:, 10]))
    q = v[v[:, 11] > 0]
    print(
        "CV joins",
        len(q),
        sum(q[:, 11]),
        np.average(q[:, 12:], weights=q[:, 11], axis=0),
    )
