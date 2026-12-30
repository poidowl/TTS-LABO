"""Within-phone and within-utterance length diagnostics. Exploratory only."""

import argparse
from collections import defaultdict
from pathlib import Path

import numpy as np
import omissions18 as om
import trial18 as t

# isort: split
from overlap import outcomes


def controls(source):
    counters = {k: defaultdict(list) for k in ("phone", "phone_clip")}
    for i, ref, own, rival, ms in source:
        _, _, sym = outcomes(ref, own)
        _, hits, _ = outcomes(ref, rival)
        for j, phone in enumerate(ref):
            group = 0 if ms[j] < 40 else 1 if ms[j] < 80 else 2
            flag = int(sym[j] == "<del>" and hits[j] == 0)
            for label, key in (("phone", phone), ("phone_clip", (phone, i))):
                counters[label][key].append((group, flag))
    return counters


def report(source):
    rows = []
    # Conditional expectation, holding the number of misses in each stratum fixed.
    for k, groups in controls(source).items():
        observed = np.zeros(3, dtype=int)
        expect = np.zeros(3)
        counts = np.zeros(3, dtype=int)
        exposed = np.zeros(3, dtype=int)
        for values in groups.values():
            g, y = np.array(values).T
            n = np.bincount(g, minlength=3)
            f = np.bincount(g[y == 1], minlength=3)
            counts += n
            observed += f
            expect += n * (sum(y) / len(y))
            if (n > 0).sum() > 1:
                exposed += f
        for j, tag in enumerate(("lt40", "40to79", "ge80")):
            rows.append(
                {
                    "control": k,
                    "ms": tag,
                    "n": int(counts[j]),
                    "observed": int(observed[j]),
                    "expected": round(float(expect[j]), 3),
                    "comparable": int(exposed[j]),
                }
            )
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("config", type=Path)
    args = parser.parse_args()
    p = argparse.Namespace(
        **{k: Path(v).resolve() for k, v in t.load(args.config).items()}
    )
    t.require(not p.out.is_relative_to(t.ROOT.parents[2]), "private output")
    t.write_csv(p.out / "length.csv", report(om.jsut(p)))
