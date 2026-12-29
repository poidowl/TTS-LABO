"""Verify counts, paired intervals, and the two previous readers' per-clip scores."""

import argparse
import json
from pathlib import Path

from stats5 import read_csv, recount

# Keep the same group order as the WAV runner. No decoder dependencies.
DEV = ("tune5", "cvdev", "multi", "dev")

ROOT = Path(__file__).resolve().parent


def verify(root):
    spec = json.loads((ROOT / "freeze.json").read_text())
    panels = [spec["benchmark"], *DEV, *spec["diagnostics"]]
    rows, table = recount(root, panels, spec)
    prior = read_csv(ROOT.parent / "round05/results/paired.csv")

    def references(records):
        return sorted(
            [
                r
                for r in records
                if r["method"] in ("R4", "R5") and r["group"] != spec["benchmark"]
            ],
            key=lambda r: (r["group"], r["clip"], r["method"]),
        )

    if references(rows) != references(prior):
        raise ValueError("earlier reader results changed")
    print(
        "Verified",
        len(rows),
        "edit records,",
        len(references(prior)),
        "replications and",
        len(table),
        "summaries",
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("results", type=Path, nargs="?", default=ROOT / "results")
    verify(p.parse_args().results)
