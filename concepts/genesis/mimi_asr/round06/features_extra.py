"""Cache the exact acoustic frontend on private additional training WAVs."""

import json
import os
import sys
import time
from pathlib import Path

import numpy as np
from features import features


def cache(root):
    t = time.time()
    dest = root / "features"
    dest.mkdir(exist_ok=True)
    meta = json.loads((root / "references.json").read_text())
    for i, name in enumerate(sorted(meta)):
        h = dest / f"{i}.npz"
        if not h.exists():
            path = root / "wavs" / name
            f = features(path)
            if f["signature"] != meta[name]["sha256"]:
                raise ValueError("wrong training clip")
            with h.with_suffix(".tmp").open("wb") as file:
                np.savez(file, **f)
            h.with_suffix(".tmp").replace(h)
        else:
            with np.load(h) as f:
                assert f["signature"] == meta[name]["sha256"]
        if (i + 1) % 250 == 0 or i + 1 == len(meta):
            print(i + 1, round(time.time() - t, 1), flush=True)


if __name__ == "__main__":
    os.umask(0o077)
    cache(Path(sys.argv[1]))
