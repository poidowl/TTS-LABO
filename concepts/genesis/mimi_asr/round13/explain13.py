"""Factorial R10 -> R11 replay and fixed path R10 -> R12 cost accounting.

A post-hoc diagnostic. No transcript, threshold or reference length in search.
Keep full paths local. Regenerate aggregate counts from previous predictions.
"""

import argparse
import json
import os
from pathlib import Path

import background7 as bg
import context12
import foreground8
import frames12
import listen11
import listen12
import numpy as np
import run_fleurs as fe
import warp9
from dataset import sha
from listen9 import difference, original
from listen10 import BEAM, CUTOFF, first_path
from repeats import describe
from timeline13 import request
from window11 import channels, evaluate

HERE = Path(__file__).resolve().parent
# Graph / strength of the first pass / acoustic replacement. Names are diagnoses.
DESIGNS = {
    "R10": ("long", 1.0, "none"),
    "counts": ("extended", 1.0, "none"),
    "history": ("scaled", 1.0, "none"),
    "support": ("long", 0.5, "none"),
    "window": ("long", 1.0, "window"),
    "no_window": ("scaled", 0.5, "none"),
    "full_support": ("scaled", 1.0, "window"),
    "old_history": ("long", 0.5, "window"),
    "no_vane": ("scaled", 0.5, "without_rank"),
    "R11": ("scaled", 0.5, "window"),
    "split_old_support": ("scaled", 0.5, "split"),
    "split_full_support": ("scaled", 1.0, "split"),
    "R12": ("scaled", 0.3, "split"),
}
TERMS = ("main", "support", "acoustic", "history", "duration", "boundary", "charge")


def ledger(trace, search, parts, duration, edge, charge):
    """Cost of a complete path, including the terminating pause transition."""
    prev = 0
    start = 0
    m = search.labels
    g = search.graph
    audio = np.zeros(len(parts))
    history = dur = boundary = paid = 0.0
    for symbol, a, b in trace:
        if start != a or a >= b or b > len(parts[0]):
            raise ValueError("incomplete or invalid path")
        y = m.index(symbol)
        d = b - a
        i = a + (d + 2) // 3
        j = b - d // 3
        for f, v in enumerate(parts):
            audio[f] += (
                v[a:i, y, 0].sum(dtype=float)
                + v[i:j, y, 1].sum(dtype=float)
                + v[j:b, y, 2].sum(dtype=float)
            )
        dur += duration[d - 1, y]
        if y != search.pause:
            paid += charge
        if a:
            boundary += edge[a, g.last[prev], y]
        history += g.cost[prev, y]
        prev = g.advance[prev, y]
        start = b
    if not trace or start != len(parts[0]):
        raise ValueError("incomplete path")
    history += g.cost[prev, search.pause]
    boundary += edge[start, g.last[prev], search.pause]
    return np.array([*audio, history, dur, boundary, paid])


def replay_one(reader, p, rec):
    f, guard, route = foreground8.process(*bg.read_input(p))
    if guard != rec["guard"] or route != rec["mode"] or sha(p) != rec["input"]:
        raise ValueError("not the same recording and routing")
    if f is None:
        raise ValueError("unexpected non-speech")
    base = original(reader, f)
    rate = warp9.choose(f, reader.large, reader.phone, reader.calibration)
    cost = base.cost
    if rate != 1:
        cost = cost + (1.45 if route == "raw" else 1.0) * difference(
            reader, f, base, rate
        )
    supported, duration, edge, margins, path = first_path(base, cost)
    previous = base.aux + 10.0 * (cost - base.cost)
    new = {}
    warped = warp9.remap(f, rate)
    for name in ("window", "without_rank"):
        x = channels(warped, reader.large, name == "window")
        new[name] = evaluate(x, reader.windows[name])
    z = frames12.coords(f, reader.large, rate, reader.windows[frames12.BASIS])
    new["split"] = context12.evidence(z, reader.variant["split"])
    traces = {}
    audits = {}
    for k, (graph, level, model) in DESIGNS.items():
        if model == "split":
            v = listen12.refine(cost, supported, previous, new[model], level)
        else:
            adj = None if model == "none" else 0.05 * (new[model] - previous)
            v = listen11.final_cost(cost, supported, level, adj)
        search = reader.search[graph]
        seg, report = search.decode(
            v, duration, edge, margins, path, listen11.CHARGE, beam=BEAM, cutoff=CUTOFF
        )
        seq = [s for s, _, _ in seg if s != "_"]
        if k in rec["pred"] and seq != rec["pred"][k]:
            raise ValueError("incorrect frozen replay for " + k)
        traces[k] = seq
        if k in fe.METHODS:
            parts = (
                cost,
                (supported - cost) * level,
                v - (cost + (supported - cost) * level),
            )
            audits[k] = (
                seg,
                (search, parts, duration, edge, listen11.CHARGE),
                report[0],
            )
    # Same two candidate paths, charged under two different objectives.
    # A negative difference prefers the newer path. Both were admissible.
    compare = {}
    for k in ("R11", "R12"):
        entries = {}
        for name in ("R10", k):
            _best, args, score = audits[name]
            a = ledger(audits["R10"][0], *args)
            b = ledger(audits[k][0], *args)
            if not np.isclose(
                (a if name == "R10" else b).sum(), score, atol=0.002, rtol=1e-6
            ):
                raise ValueError("cost mismatch for " + name)
            entries[name] = (b - a).tolist()
        compare[k] = entries
    return {"input": rec["input"], "hyp": traces, "cost": compare}


def replay(work, wavs, pred, out, part):
    reader = listen12.Reader12(work)
    if json.loads(json.dumps(reader.design())) != json.loads(fe.LOCK.read_text()):
        raise ValueError("wrong models")
    out.mkdir(exist_ok=True)
    seen = set()

    def inputs():
        for i, r, _ in request(pred):
            seen.add(i)
            if part != "other":
                yield i, r
        if part != "runs":
            for i in range(fe.SPLIT["clips"]):
                if i not in seen:
                    yield i, json.loads((pred / f"{i:04d}.json").read_text())

    for i, rec in inputs():
        dest = out / f"{i:04d}.json"
        if dest.exists():
            data = json.loads(dest.read_text())
            if (
                data["input"] != rec["input"]
                or tuple(data["hyp"]) != tuple(DESIGNS)
                or any(data["hyp"][m] != rec["pred"][m] for m in fe.METHODS)
            ):
                raise ValueError("wrong checkpoint")
            continue
        data = replay_one(reader, wavs / rec["file"], rec)
        with dest.open("x") as f:
            json.dump(data, f)
        print(i, [describe(v)[0] for v in data["hyp"].values()], flush=True)


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    for k in ("work", "wavs", "pred", "out"):
        ap.add_argument(k, type=Path)
    ap.add_argument("--part", choices=["runs", "other", "all"], default="all")
    replay(**vars(ap.parse_args()))
