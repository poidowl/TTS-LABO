"""Predict Japanese FLEURS from anonymous WAVs only. Never open transcripts."""

import argparse
import json
import os
import time
from pathlib import Path

import verify12
from dataset import sha
from listen12 import HERE as R12
from listen12 import Reader12
from run_panel import validate

HERE = Path(__file__).resolve().parent
SPLIT = json.loads((HERE / "split.json").read_text())
METHODS = ("R10", "R11", "R12")
LOCK = R12 / "freeze.json"


def protocol():
    return {
        "split": sha(HERE / "split.json"),
        "decoder": sha(LOCK),
        "runner": sha(Path(__file__)),
        "methods": list(METHODS),
    }


def ids(n, shard, shards):
    if not 0 <= shard < shards <= n:
        raise ValueError("require 0 <= shard < shards <= recordings")
    return range(shard, n, shards)


def predict(reader, wavs, out, shard=0, shards=1):
    start = time.process_time()
    spec = protocol()
    count = SPLIT["clips"]
    indices = ids(count, shard, shards)
    if sorted(p.name for p in wavs.glob("*.wav")) != [
        f"{i:04d}.wav" for i in range(count)
    ]:
        raise ValueError("wrong inventory")
    out.mkdir(parents=True, exist_ok=True)
    for k, i in enumerate(indices, 1):
        name = f"{i:04d}.wav"
        p = wavs / name
        h = sha(p)
        target = out / f"{i:04d}.json"
        if target.exists():
            data = json.loads(target.read_text())
            if (data["protocol"], data["file"], data["input"]) != (
                spec,
                name,
                h,
            ) or tuple(data["pred"]) != METHODS:
                raise ValueError("stale or wrong checkpoint")
            continue
        pred, guard, mode = reader.hear(p, METHODS)
        data = {
            "protocol": spec,
            "file": name,
            "input": h,
            "guard": guard,
            "mode": mode,
            "pred": pred,
        }
        with target.open("x") as stream:
            json.dump(data, stream)
        if k % 25 == 0:
            print(
                "processed",
                k,
                "of",
                len(indices),
                round(time.process_time() - start, 1),
                flush=True,
            )
    print(
        "done", shard, len(indices), round(time.process_time() - start, 1), flush=True
    )


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", type=Path)
    parser.add_argument("wavs", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--shard", type=int, default=0)
    parser.add_argument("--shards", type=int, default=1)
    args = parser.parse_args()
    verify12.sources()
    model = Reader12(args.work)
    validate(model, LOCK)
    predict(model, args.wavs, args.out, args.shard, args.shards)
