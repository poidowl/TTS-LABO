"""Replay the sealed FLEURS paths with all pauses, only for post-hoc diagnosis."""

import argparse
import json
import os
from itertools import groupby
from pathlib import Path

import run_fleurs as fe
from dataset import sha
from listen12 import Reader12
from repeats import describe


def runs(trace, symbol="a", length=20):
    """Compare actual adjacent segments and adjacent non-pause labels."""
    at = 0
    indexed = []
    for i, (s, a, b) in enumerate(trace):
        if not s or at != a or b <= a:
            raise ValueError("discontinuous path")
        if s != "_":
            indexed.append((s, i))
        at = b
    for s, g in groupby(indexed, key=lambda t: t[0]):
        ids = [i for _, i in g]
        if s != symbol or len(ids) < length:
            continue
        span = trace[ids[0] : ids[-1] + 1]
        pieces = [
            len(list(q)) for c, q in groupby(span, key=lambda t: t[0]) if c == symbol
        ]
        durations = [trace[i][2] - trace[i][1] for i in ids]
        frames = span[-1][2] - span[0][1]
        yield {
            "n": len(ids),
            "longest": max(pieces),
            "blocks": len(pieces),
            "pauses": len(span) - len(ids),
            "gap": frames - sum(durations),
            "frames": frames,
            "durations": durations,
            "left": ids[0] == indexed[0][1],
            "right": ids[-1] == indexed[-1][1],
        }


def request(pred):
    spec = fe.protocol()
    for i in range(fe.SPLIT["clips"]):
        rec = json.loads((pred / f"{i:04d}.json").read_text())
        if (
            rec["protocol"] != spec
            or rec["file"] != f"{i:04d}.wav"
            or tuple(rec["pred"]) != fe.METHODS
        ):
            raise ValueError("incorrect baseline")
        methods = [m for m in fe.METHODS if describe(rec["pred"][m])[1]]
        if methods:
            yield i, rec, methods


def replay(work, wavs, pred, out):
    reader = Reader12(work)
    if json.loads(json.dumps(reader.design())) != json.loads(fe.LOCK.read_text()):
        raise ValueError("wrong models")
    out.mkdir(exist_ok=True)
    for i, rec, methods in request(pred):
        path = wavs / rec["file"]
        if sha(path) != rec["input"]:
            raise ValueError("wrong file")
        dest = out / f"{i:04d}.json"
        if dest.exists():
            data = json.loads(dest.read_text())
        else:
            timeline, guard, mode = reader.hear(path, methods, True)
            data = {
                "timeline": timeline,
                "guard": guard,
                "mode": mode,
                "input": rec["input"],
            }
        if (
            any(data[k] != rec[k] for k in ("input", "guard", "mode"))
            or list(data["timeline"]) != methods
        ):
            raise ValueError("wrong routing")
        for m, t in data["timeline"].items():
            if [s for s, _, _ in t if s != "_"] != rec["pred"][m]:
                raise ValueError("failed to replay")
            rows = list(runs(t))
            if not rows:
                raise ValueError("run missing")
            print(i, m, [(r["n"], r["longest"], r["pauses"]) for r in rows], flush=True)
        if not dest.exists():
            with dest.open("x") as f:
                json.dump(data, f)


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    for k in ("work", "wavs", "pred", "out"):
        ap.add_argument(k, type=Path)
    replay(**vars(ap.parse_args()))
