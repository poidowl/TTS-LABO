"""Rebuild the FLEURS tables offline from anonymous per-recording counts."""

import argparse
import json
from pathlib import Path

import numpy as np
import verify9
import verify10
import verify12
from dataset import sha
from stats5 import COUNTS, interval

HERE = Path(__file__).resolve().parent
SPLIT = json.loads((HERE / "split.json").read_text())
METHODS = ("R10", "R11", "R12")
SEED = 122913
SAMPLES = 20000


def sources():
    verify12.sources()
    lock = json.loads((HERE / "protocol.json").read_text())
    for name, value in lock["files"].items():
        if sha(HERE / name) != value:
            raise ValueError("changed source " + name)
    if (lock["methods"], lock["seed"], lock["resamples"]) != (
        list(METHODS),
        SEED,
        SAMPLES,
    ):
        raise ValueError("protocol mismatch")


def totals(rows, split=SPLIT):
    """Require aligned, complete per-clip comparisons, including empty hypotheses."""
    if len(rows) != split["clips"] * len(METHODS):
        raise ValueError("incomplete predictions")
    for j, r in enumerate(rows):
        i, k = divmod(j, len(METHODS))
        ref = rows[j - k]
        if (
            r["group"] != "fleurs"
            or r["clip"] != i
            or r["method"] != METHODS[k]
            or ref["kind"] not in ("simple", "other")
        ):
            raise ValueError("unknown, repeated or reordered recording")
        verify9.valid_row(verify10.stripped(r), ref["kind"], ref)
    output = []
    for group in ("all", "simple", "other"):
        sel = [r for r in rows if group == "all" or r["kind"] == group]
        sets = {m: [r for r in sel if r["method"] == m] for m in METHODS}
        n = np.array([r["length"] for r in sets["R10"]], dtype=np.int64)
        if (
            len(n) != split[group]["clips"]
            or n.sum() != split[group]["phones"]
            or not len(n)
        ):
            raise ValueError("wrong size for " + group)
        for m, baseline in (
            ("R10", "R10"),
            ("R11", "R10"),
            ("R12", "R10"),
            ("R12", "R11"),
        ):
            clips = sets[m]
            counts = {
                k: sum(r[k] for r in clips) for k in (*COUNTS, *verify10.DIAGNOSTICS)
            }
            diff = np.array(
                [
                    a["errors"] - b["errors"]
                    for a, b in zip(clips, sets[baseline], strict=True)
                ]
            )
            lo, hi = interval(diff, n, SEED, SAMPLES) if m != baseline else (0.0, 0.0)
            output.append(
                {
                    "group": group,
                    "method": m,
                    "baseline": baseline,
                    "clips": len(n),
                    "empty": sum(r["D"] == r["length"] and r["I"] == 0 for r in clips),
                    **counts,
                    "PER": round(100 * counts["errors"] / counts["length"], 3),
                    "delta": int(diff.sum()),
                    "delta_pp": round(100 * int(diff.sum()) / counts["length"], 3),
                    "low_pp": lo,
                    "high_pp": hi,
                    "wins": int((diff < 0).sum()),
                    "ties": int((diff == 0).sum()),
                    "losses": int((diff > 0).sum()),
                }
            )
    return output


def verify(out):
    sources()
    pairs = verify10.read(out / "paired.csv")
    stats = totals(pairs)
    verify9.match(out / "totals.csv", stats)
    print("Verified", len(pairs), "paired records and", len(stats), "comparisons")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("out", type=Path, nargs="?", default=HERE / "results")
    verify(ap.parse_args().out)
