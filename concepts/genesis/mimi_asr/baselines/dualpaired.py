"""Paired PER intervals and sensitivity to removing any one recording."""

import argparse
import sys
from pathlib import Path

import numpy as np
from dualstats import BASES, HERE, METHODS, checked, read

if __name__ == "__main__":
    sys.path.insert(0, str(HERE.parent / "round05"))
from stats5 import interval, write_csv


def compare(rows):
    bank = checked(rows)
    for method in METHODS[2:]:
        for truth in BASES:
            k = truth + "_E"
            n = np.array([bank[i, "R13"][truth] for i in range(128)])
            diff = np.array(
                [bank[i, "R13"][k] - bank[i, method][k] for i in range(128)]
            )
            total = int(diff.sum())
            without = total - diff
            low, high = interval(diff, n, 122922, 20000)
            yield {
                "rival": method,
                "reference": truth,
                "R13_minus_rival": total,
                "pp": round(100 * total / int(n.sum()), 3),
                "low": low,
                "high": high,
                "leave_one_min": int(without.min()),
                "leave_one_max": int(without.max()),
                "different_sign": int((np.sign(without) != np.sign(total)).sum()),
            }


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("folder", nargs="?", type=Path, default=HERE)
    ap.add_argument("--write", action="store_true")
    args = ap.parse_args()
    data = list(compare(read(args.folder / "dual.csv")))
    path = args.folder / "dual-paired.csv"
    if args.write:
        write_csv(path, data)
    elif [{k: str(v) for k, v in r.items()} for r in data] != read(path):
        raise ValueError("paired results changed")
    print(len(data), "paired comparisons")
