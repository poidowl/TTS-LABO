"""Inspect one-edit alternatives on development recordings only. No training."""

import argparse
import json
from collections import Counter
from pathlib import Path

from edit10 import labels
from listen9 import Reader9
from run_panel import DEV, source, validate
from summary import edits


def inspect(root):
    reader = Reader9(root)
    validate(reader, Path(__file__).resolve().parent.parent / "round09/freeze.json")
    counts = Counter()
    total = 0
    for group in DEV:
        src = source(root / "panels", group)
        runs = {
            p.name: reader.listen(p, trace=True)["R9"]
            for p in sorted((src / "wavs").glob("*.wav"))
        }
        ref = json.loads((src / "phones.json").read_text())
        if not ref or runs.keys() != ref.keys():
            raise ValueError("missing development inputs")
        for key, arr in runs.items():
            phones = [
                s.lower() if s in ("I", "U") else s
                for s in ref[key]
                if s not in ("_", "sil", "pau")
            ]
            counts.update((kind, v) for kind, _, v in labels(phones, arr))
            total += edits(phones, [s for s, _, _ in arr if s != "_"])[0]
    print("original errors", total)
    print("site  improves unchanged worsens")
    for site in ("cl+", "cl-", "V+", "V-"):
        print(site, *(counts[site, gain] for gain in (1, 0, -1)))


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("work", type=Path)
    inspect(args.parse_args().work)
