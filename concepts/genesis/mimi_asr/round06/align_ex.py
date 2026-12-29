"""Assign frames to the training phone sequence using the frozen R4 large acoustic model."""

import json
import os
import sys
import time
from pathlib import Path

import numpy as np
from mixtures import align, fastcost, load, model_of, project, states


def align_extra(root, model_path):
    t = time.time()
    pack = load(model_path)
    m = model_of(pack)
    data = json.loads((root / "phones.json").read_text())
    meta = json.loads((root / "references.json").read_text())
    if data.keys() != meta.keys():
        raise ValueError("metadata mismatch")
    rows = []
    output = root / "u.f32"
    with output.with_suffix(".part").open("wb") as stream:
        for i, key in enumerate(sorted(data)):
            f = load(root / "features" / f"{i}.npz")
            if str(f["signature"]) != meta[key]["sha256"]:
                raise ValueError("wrong training clip")
            u = project(f, pack).astype("f")
            u.tofile(stream)
            ids = np.unique([m.labels.index(s) for s in ["_"] + data[key]])
            cuts = np.r_[pack["index"], len(pack["mu"])]
            states_ids = (ids[:, None] * 3 + np.arange(3)).reshape(-1)
            pieces = [np.arange(cuts[s], cuts[s + 1]) for s in states_ids]
            select = np.concatenate(pieces)
            idx = np.r_[0, np.cumsum(list(map(len, pieces)))[:-1]]
            cost = fastcost(u, tuple(pack[name][select] for name in ("mu", "p", "det")))
            small = -np.logaddexp.reduceat(
                pack["logw"][None, select] - cost, idx, axis=1
            )
            c = np.full((len(u), len(m.labels), 3), np.inf)
            c[:, ids, :] = small.reshape(len(u), -1, 3)
            r = align(m, c / 5, data[key], f["level"])
            if [s for s, _, _ in r if s != "_"] != data[key] or r[-1][2] != len(u):
                raise ValueError("bad forced alignment")
            rows.append(r)
            if (i + 1) % 200 == 0 or i + 1 == len(data):
                print(i + 1, round(time.time() - t, 1), flush=True)
    output.with_suffix(".part").replace(output)
    (root / "alignment.json").write_text(json.dumps(rows))
    target = np.concatenate(states(rows, m.labels))
    if output.stat().st_size != len(target) * 4 * pack["A"].shape[1]:
        raise ValueError("frame count mismatch")
    np.save(root / "y.npy", target)


if __name__ == "__main__":
    os.umask(0o077)
    align_extra(Path(sys.argv[1]), sys.argv[2])
