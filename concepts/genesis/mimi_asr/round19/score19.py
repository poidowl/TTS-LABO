"""Post-decode JSUT diagnostics. Do not open labels until all paths are stored."""

import hashlib
import json
import sys
from collections import Counter
from pathlib import Path

import numpy as np

from link19 import MODES, ROOT
from mask19 import PANEL, lab, study, wavpath

sys.path.insert(0, str(ROOT / "baselines"))
from overlap import grid, outcomes
from stats5 import interval


def edits(ref, hyp):
    g = grid(ref, hyp)
    i, j = len(ref), len(hyp)
    e = int(g[-1, -1])
    s = d = ins = 0
    while i or j:
        if i and j and g[i, j] == g[i - 1, j - 1] + (ref[i - 1] != hyp[j - 1]):
            s += int(ref[i - 1] != hyp[j - 1])
            i -= 1
            j -= 1
        elif i and g[i, j] == g[i - 1, j] + 1:
            d += 1
            i -= 1
        else:
            ins += 1
            j -= 1
    if s + d + ins != e:
        raise ValueError("bad edit path")
    return e, s, d, ins


def summarize(c, folder):
    if set(folder.glob("*.json")) != {folder / f"{i}.json" for i in PANEL}:
        raise ValueError("panel not complete")
    merkle = json.loads((Path(c["work"]) / "combined.json").read_text())["signatures"]

    def sha(p):
        return hashlib.sha256(p.read_bytes()).hexdigest()

    for i in range(1, 1095):
        wav = wavpath(c, i)
        if [sha(wav), sha(wav.with_suffix(".lab"))] != merkle[i - 1]:
            raise ValueError("source mismatch")
    rows = {k: [] for k in MODES}
    counts = Counter()
    drops = set()
    n = []
    for i in PANEL:
        rec = json.loads((folder / f"{i}.json").read_text())
        if rec["wav"] != merkle[i - 1][0] or tuple(rec["paths"]) != MODES:
            raise ValueError("unpaired")
        spans = lab(wavpath(c, i))
        ref = [p for a, b, p in spans]
        n.append(len(ref))
        short = np.array([(b - a) < 2400 for a, b, p in spans])
        for k, seq in rec["paths"].items():
            hyp = [p for p, a, b in seq if p != "_"]
            e, code, sym = outcomes(ref, hyp)
            omit = np.array([x == "<del>" for x in sym])
            if k == "base":
                missing = omit.copy()
                good = code == 0
                for j in np.where(omit & short)[0]:
                    drops.add((i, int(j)))
                for j, (a, b, p) in enumerate(spans):
                    group = (
                        "lt30" if b - a < 1440 else "lt50_ge30" if short[j] else "ge50"
                    )
                    counts[group] += 1
                    counts[group + "_drop"] += int(omit[j])
            row = edits(ref, hyp)
            if row[0] != e:
                raise ValueError("bad count")
            rows[k].append(
                [
                    *row,
                    omit.sum(),
                    (omit & short).sum(),
                    (missing & short & (code == 0)).sum(),
                    (good & (code == 1)).sum(),
                    (good & omit).sum(),
                    sum(b - a < 3 and p != "_" for p, a, b in seq),
                ]
            )
    n = np.array(n)
    if sum(n) != 12858:
        raise ValueError("unexpected reference count")
    data = {}
    for k in MODES:
        r = np.array(rows[k])
        d = r[:, 0] - np.array(rows["base"])[:, 0]
        data[k] = dict(
            zip(
                "E S D I forced forcedShort recoveredShort lost newDrops sub30".split(),
                r.sum(0).tolist(),
            ),
            PER=round(float(100 * r[:, 0].sum() / n.sum()), 4),
            win=int((d < 0).sum()),
            tie=int((d == 0).sum()),
            loss=int((d > 0).sum()),
            CI=interval(d, n, 2019, 20000),
        )
    if data["base"]["E"] != 791 or len(drops) != 63:
        raise ValueError("failed replay")
    return {
        "clips": len(n),
        "phones": int(n.sum()),
        "length": counts,
        "runs": data,
    }, drops


if __name__ == "__main__":
    c = json.loads(Path(sys.argv[1]).read_text())
    result, drops = summarize(c, Path(sys.argv[2]))
    result["mask"] = study(c, drops)
    print(json.dumps(result, indent=2))
