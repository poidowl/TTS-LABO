"""Count direct and pause-interrupted runs in complete decoder timelines."""

import argparse
import json
from collections import Counter
from pathlib import Path
from statistics import median

from run_fleurs import METHODS
from stats5 import write_csv
from timeline13 import request, runs


def count(traces):
    clips = 0
    direct = 0
    solid = 0
    rows = []
    for trace in traces:
        found = list(runs(trace))
        if not found:
            raise ValueError("missing long run")
        clips += 1
        rows.extend(found)
        direct += int(any(r["longest"] >= 20 for r in found))
        solid += int(any(not r["pauses"] for r in found))
    lens = [d for r in rows for d in r["durations"]]
    if not lens:
        raise ValueError("empty comparison")
    totals = Counter()
    for r in rows:
        totals["runs"] += 1
        totals["solid_runs"] += int(r["pauses"] == 0)
        totals["direct_runs"] += int(r["longest"] >= 20)
        totals["left"] += int(r["left"])
        totals["right"] += int(r["right"])
        totals["internal"] += int(not r["left"] and not r["right"])
        totals["pause_segments"] += r["pauses"]
        totals["pause_frames"] += r["gap"]
    return dict(
        clips=clips,
        clips_with_direct=direct,
        clips_with_solid=solid,
        **totals,
        longest_direct=max(r["longest"] for r in rows),
        longest_scored=max(r["n"] for r in rows),
        tokens=len(lens),
        token_frames=sum(lens),
        min_ms=min(lens) * 10,
        median_ms=median(lens) * 10,
        max_ms=max(lens) * 10,
    )


def aggregate(pred, local):
    methods = {k: [] for k in METHODS}
    seen = set()
    for i, rec, keys in request(pred):
        p = local / f"{i:04d}.json"
        seen.add(p)
        data = json.loads(p.read_text())
        if (
            any(data[k] != rec[k] for k in ("guard", "mode", "input"))
            or list(data["timeline"]) != keys
        ):
            raise ValueError("timeline mismatch")
        for k, t in data["timeline"].items():
            if [s for s, _, _ in t if s != "_"] != rec["pred"][k]:
                raise ValueError("hypothesis mismatch")
            methods[k].append(t)
    if seen != set(local.glob("*.json")):
        raise ValueError("unexpected extra files")
    return [dict(method=k, **count(v)) for k, v in methods.items()]


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("pred", type=Path)
    ap.add_argument("local", type=Path)
    ap.add_argument("dest", type=Path)
    args = ap.parse_args()
    write_csv(args.dest, aggregate(args.pred, args.local))
