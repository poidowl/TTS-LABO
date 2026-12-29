"""Score sealed predictions, regenerating noisy stimuli and verifying full hashes."""

import argparse
import json
import tempfile
from pathlib import Path

from listen5 import digest
from run7 import items
from run_panel import source
from stats5 import INVENTORY, write_csv
from summary import edits
from verify7 import PARTS, SPEC, summarize, verify


def compare(
    work,
    part,
    spec=SPEC,
    folder="pred7",
    observe=None,
    *,
    panels=INVENTORY,
    locate=source,
    stimuli=items,
):
    methods = tuple(spec["plans"])
    batch = json.loads((work / folder / (part + ".json")).read_text())
    if batch["design"] != spec:
        raise ValueError("different design")
    group = spec["benchmark"] if part in ("original", "mixed") else part
    inventory = panels.get(group)
    meta = {}
    if inventory:
        folder = locate(work / "panels", group)
        for name in ("phones", "references"):
            if digest(folder / (name + ".json")) != inventory[name + "_sha256"]:
                raise ValueError("reference hash mismatch")
        meta = json.loads((folder / "references.json").read_text())
    if part in ("controls", "nonspeech"):
        refs = {k: [] for k in batch["data"]}
    else:
        actual = locate(work / "panels", "j3" if group == "noise" else group)
        refs = json.loads((actual / "phones.json").read_text())
    if set(refs) != set(batch["data"]) or (inventory and set(meta) != set(refs)):
        raise ValueError("reference list mismatch")
    seen = set()
    with tempfile.TemporaryDirectory() as tmp:
        for i, (key, _, kind, original, h) in enumerate(
            stimuli(work, part, spec, Path(tmp))
        ):
            rec = batch["data"][key]
            if key in seen or (rec["kind"], rec["source"], rec["input"]) != (
                kind,
                original,
                h,
            ):
                raise ValueError("unmatched or repeated WAV")
            seen.add(key)
            if inventory and original != meta[key]["sha256"]:
                raise ValueError("source hash mismatch")
            if set(rec["pred"]) != set(methods):
                raise ValueError("method set mismatch")
            ref = [
                s.lower() if s in ("I", "U") else s
                for s in refs[key]
                if s not in ("_", "sil", "pau")
            ]
            for m in methods:
                hyp = rec["pred"][m]
                if not isinstance(hyp, list) or not all(
                    isinstance(s, str) and s != "_" for s in hyp
                ):
                    raise ValueError("expected phone list without pauses")
                e, s, d, a = edits(ref, hyp)
                if observe is not None:
                    observe(part, i, m, ref, hyp)
                yield {
                    "group": part,
                    "clip": i,
                    "kind": kind,
                    "guard": rec["guard"],
                    "mode": rec["mode"],
                    "method": m,
                    "length": len(ref),
                    "errors": e,
                    "S": s,
                    "D": d,
                    "I": a,
                    "matches": len(ref) - s - d,
                }
    if seen != set(refs):
        raise ValueError("incomplete run")


def export(work):
    out = work / "results7"
    rows = [r for p in PARTS for r in compare(work, p)]
    totals, _ = summarize(rows)
    out.mkdir(exist_ok=True)
    write_csv(out / "paired.csv", rows)
    write_csv(out / "totals.csv", totals)
    verify(out)
    for r in totals:
        if r["group"] in PARTS[:3] or (
            r["method"] in ("R6", "R7") and not r["group"].startswith("nonspeech_")
        ):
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
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("work", type=Path)
    export(p.parse_args().work)
