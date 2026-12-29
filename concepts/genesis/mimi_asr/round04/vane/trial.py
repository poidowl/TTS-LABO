"""Run from acc4 after a completed MIMI-ASR-04 replay. See README."""

import csv, json, sys
from pathlib import Path
import os
import numpy as np
from listen4 import load4, features, low, mixcost, emit
from loop4 import DEV, data, refs, costs, read
from summary import edits
import vane, vane_decode

here = Path(os.environ["VANE_WORK"]).resolve(strict=True)
table = vane.read_table(here / "voice.vane.json")
packs, best, (model, temp, scale, tri) = load4()
lm = packs["large"]["lm"] * scale
coef = vane.coefficients(table, model.labels)


def get(c, A, w, trace=False):
    return vane_decode.decode(model, c, lm, tri, A, w, trace)


def dev():
    truth = sum([refs(g) for g in DEV], [])
    cc = {k: costs(k) for k in best["weights"]}
    plans = [0, 0.25, 0.5, 1, 2, 4]
    out = {w: [] for w in plans}
    for i, f in enumerate(f for g in DEV for f in data(g)):
        c = sum(cc[k][i] * w for k, w in best["weights"].items()) / temp
        A = vane.evidence(vane.trajectory(f["mel"]), coef)
        for w in plans:
            out[w].append(get(c, A, w))
    err = {
        w: int(sum(edits(r, h)[0] for r, h in zip(truth, preds, strict=True)))
        for w, preds in out.items()
    }
    assert err[0] == best["dev_errors"]
    fit = min(plans[1:], key=err.get)
    freeze = {
        "dev": len(truth),
        "dev_errors": err,
        "nonzero": fit,
        "selected": min(plans, key=err.get),
    }
    print(freeze, flush=True)
    (here / "selection.json").write_text(json.dumps(freeze, indent=2) + "\n")


def audio_cost(g, i, path):
    # Optional local cache of the exact R4 costs. No transcription data.
    cache = Path("vane-audit", f"{g}-{i}.npz")
    if cache.is_file() and "--cache" in sys.argv:
        with np.load(cache) as z:
            return z["mel"], z["c"]
    f = features(path)
    if low(f):
        return f["mel"], None
    return f["mel"], sum(
        emit(mixcost(f, packs[k])) * w for k, w in best["weights"].items()
    ) / temp


def compare(g, gain):
    paths = sorted(Path("reserved", g, "wavs").glob("*.wav"))
    out = []
    tags = ["off", "vane", "shift"]
    for i, path in enumerate(paths):
        mel, c = audio_cost(g, i, path)
        if c is None:
            out.append([[] for _ in tags])
            continue
        v = vane.trajectory(mel)
        A = vane.evidence(v, coef)

        def trace(adj, w):
            return get(c, adj, w, True)

        rows = [trace(A, 0), trace(A, gain), trace(np.roll(A, 30, axis=0), gain)]
        if g == "cv4" and i in (18, 50):
            start = 390 if i == 18 else 219
            print(
                g,
                i,
                "probe",
                [[p for p in raw if p[1] <= start < p[2]] for raw in rows],
                flush=True,
            )
        out.append([[s for s, l, h in raw if s != "_"] for raw in rows])
    assert [o[0] for o in out] == [r["R4"] for r in read(f"preds/{g}-hits.json")]
    truth = read(Path("reserved", g, "phones.json"))
    truth = [
        [
            p.lower() if p in ("I", "U") else p
            for p in truth[f.name]
            if p not in ("_", "sil", "pau")
        ]
        for f in paths
    ]
    rows = []
    for i, (r, o) in enumerate(zip(truth, out, strict=True)):
        for tag, h in zip(tags, o, strict=True):
            n, sub, d, ins = edits(r, h)
            rows.append(
                [g, i, tag, len(r), n, sub, d, ins, len(r) - sub - d, int(h != o[0])]
            )
    for tag in tags:
        x = np.array([z[3:] for z in rows if z[2] == tag])
        diff = x[:, 1] - np.array([z[4] for z in rows if z[2] == "off"])
        print(
            g,
            tag,
            x.sum(0).tolist(),
            "net",
            diff.sum(),
            "wins",
            sum(diff < 0),
            "losses",
            sum(diff > 0),
            flush=True,
        )
    with open(here / (g + ".csv"), "w") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow("group clip method phones edits S D I matches changed".split())
        writer.writerows(rows)


if __name__ == "__main__":
    if "--eval-only" not in sys.argv:
        dev()
    gain = read(here / "selection.json")["nonzero"]
    for g in ["cv4", "cv5"]:
        compare(g, gain)
