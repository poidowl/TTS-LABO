"""Rank the annotated phone near its estimated JSUT interval, after recognition."""

import argparse
from collections import Counter
from pathlib import Path

import numpy as np
import omissions18 as om
import trial18 as t

# isort: split
import alternatives as alt
from overlap import outcomes


def ranks(cost):
    """Most favorable phase at each frame, lower cost first. Ties share rank."""
    x = cost.min(2) if cost.ndim == 3 else cost
    return (x[:, :, None] > x[:, None, :]).sum(2) + 1


def positions(reader, p):
    for j, (_, ref, base, rival, ms) in zip(t.trial15.PRIMARY, om.jsut(p), strict=True):
        wav = p.j2 / f"BASIC5000_{j:04d}.wav"
        f0, x = alt.bg.read_input(wav)
        h, _, mode, a = alt.bed13.route(f0, x)
        f, mode = alt.bed13.revise(h, mode, a, len(x), "R13")
        seg, args, _, m, _ = alt.record(reader, f, mode)
        t.require(t.fold([s for s, _, _ in seg]) == base, "different output")
        search, parts, _, _, _ = args
        labels = search.labels
        stages = (ranks(parts[0]), ranks(-m[0]), ranks(sum(parts)))
        centers = np.arange(len(stages[0])) * 480 + 240
        _, good, miss = outcomes(ref, base)
        _, other, _ = outcomes(ref, rival)
        assigned = np.array([s for s, a, b in seg for _ in range(a, b)])
        t.require(len(assigned) == len(centers), "bad frame count")
        for k, (u, v, sym) in enumerate(t.scenes17.labels(wav)):
            t.require(ref[k] == sym, "wrong phone")
            if other[k] != 0 or (miss[k] != "<del>" and good[k] != 0):
                continue
            ix = labels.index(sym)
            flank = {ref[j] for j in (k - 1, k + 1) if 0 <= j < len(ref)}
            short = "lt40" if ms[k] < 40 else "ge80" if ms[k] >= 80 else "40to79"
            kind = "drop" if miss[k] == "<del>" else "hit"
            for pad in (0, 20):
                take = (centers >= u - pad * 48) & (centers < v + pad * 48)
                row = Counter(n=1)
                if take.any():
                    row["measured"] = 1
                    selected = set(assigned[take])
                    row["same"] = int(sym in selected)
                    row["flank"] = int(bool(flank & selected) and sym not in selected)
                    row["pause_only"] = int(selected == {"_"})
                    for key, matrix in zip(
                        ("main", "posterior", "final"), stages, strict=True
                    ):
                        top = int(matrix[take, ix].min())
                        for r in (1, 3, 5):
                            row[key + str(r)] = int(top <= r)
                yield pad, short, kind, row


def measure(p):
    reader = t.hear.reader(p.r3, p.work, "R17")
    counts = {}
    for pad, short, kind, row in positions(reader, p):
        for group in (short, "all"):
            counts.setdefault((pad, group, kind), Counter()).update(row)
    return [
        dict(extra_ms=pad, length=length, outcome=kind, **counter)
        for (pad, length, kind), counter in sorted(counts.items())
    ]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("config", type=Path)
    args = parser.parse_args()
    p = argparse.Namespace(
        **{k: Path(v).resolve() for k, v in t.load(args.config).items()}
    )
    t.require(not p.out.is_relative_to(t.ROOT.parents[2]), "private output")
    t.write_csv(p.out / "frames.csv", measure(p))
