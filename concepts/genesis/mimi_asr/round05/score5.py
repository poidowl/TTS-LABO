"""Attach offline references to sealed audio-only predictions. Export counts only."""

import argparse
import json
from pathlib import Path

from listen5 import digest
from run_panel import source
from stats5 import INVENTORY, PANELS, SPEC, describe, write_csv
from summary import edits


def compare(group, panels, predictions, spec):
    root = source(panels, group)
    batch = json.loads((predictions / (group + ".json")).read_text())
    if batch["design"] != spec:
        raise ValueError("unexpected experiment design")
    files = sorted((root / "wavs").glob("*.wav"))
    keys = [p.name for p in files]
    if sorted(batch["data"]) != keys:
        raise ValueError("different WAV list")
    if group in INVENTORY:
        for name in ("phones", "references"):
            if digest(root / (name + ".json")) != INVENTORY[group][name + "_sha256"]:
                raise ValueError("reference hash mismatch")
        wavs = json.loads((root / "references.json").read_text())
    label = source(panels, "j3" if group == "noise" else group)
    refs = (
        {k: [] for k in keys}
        if group == "controls"
        else json.loads((label / "phones.json").read_text())
    )
    if sorted(refs) != keys:
        raise ValueError("reference key mismatch")
    rows = []
    for i, path in enumerate(files):
        k = path.name
        rec = batch["data"][k]
        h = rec["wav_sha256"]
        if h != digest(path) or (group in INVENTORY and h != wavs[k]["sha256"]):
            raise ValueError("WAV mismatch")
        ref = [
            s.lower() if s in ("I", "U") else s
            for s in refs[k]
            if s not in ("_", "sil", "pau")
        ]
        for name, hyp in rec["pred"].items():
            e, s, d, a = edits(ref, hyp)
            rows.append(
                {
                    "group": group,
                    "clip": i,
                    "method": name,
                    "length": len(ref),
                    "errors": e,
                    "S": s,
                    "D": d,
                    "I": a,
                    "matches": len(ref) - s - d,
                }
            )
    return rows


def export(panels, predictions, out, groups, spec):
    rows = [r for g in groups for r in compare(g, panels, predictions, spec)]
    table = describe(rows, groups, spec)
    out.mkdir(parents=True, exist_ok=True)
    write_csv(out / "paired.csv", rows)
    write_csv(out / "totals.csv", table)
    for r in table:
        if r["group"] == spec["benchmark"] or r["method"] in spec["comparison"]:
            print(
                r["group"],
                r["method"],
                r["errors"],
                r["PER"],
                r["delta_pp"],
                r["low_pp"],
                r["high_pp"],
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ["panels", "predictions", "out"]:
        parser.add_argument(name, type=Path)
    p = parser.parse_args()
    export(p.panels, p.predictions, p.out, PANELS, SPEC)
