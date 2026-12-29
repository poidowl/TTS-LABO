"""Blind one-recording-at-a-time runner. No reference files in this step."""

import argparse
import json
import os
import tempfile
import time
from pathlib import Path

from corrupt import assignments, controls, save
from listen5 import digest
from listen7 import HERE, reader
from pcm7 import precise
from run_panel import source, validate

DEV = ("tune5", "cvdev", "multi", "dev", "noise", "controls", "cv3", "j3", "v3")
PARTS = ("original", "mixed", "nonspeech")
LOCK = HERE / "freeze.json"


def items(work, part, spec, tmp):
    p = tmp / "input.wav"
    seed = spec["noise_seed"]
    if part == "nonspeech":
        for k, i, sr, x in controls(seed):
            h = save(p, sr, x)
            yield k + str(i), p, k, None, h
        return
    group = spec["benchmark"] if part in PARTS else part
    paths = sorted((source(work / "panels", group) / "wavs").glob("*.wav"))
    if not paths:
        raise ValueError("empty audio panel")
    names = assignments(len(paths), seed)
    for i, path in enumerate(paths):
        h = digest(path)
        if part == "mixed":
            kind = names[i]
            sr, x = precise(path, kind, i, seed, spec["snr_db"])
            yield path.name, p, kind, h, save(p, sr, x)
        else:
            yield path.name, path, part, h, h


def run(engine, base, part, folder="pred7"):
    start = time.process_time()
    spec = engine.design()
    dest = base / folder / (part + ".json")
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists():
        raise FileExistsError(dest)
    out = {}
    with tempfile.TemporaryDirectory() as tmp:
        for key, p, kind, original, actual in items(base, part, spec, Path(tmp)):
            pred, guard, mode = engine.hear(p, tuple(spec["plans"]))
            if key in out:
                raise ValueError("duplicate key")
            out[key] = {
                "source": original,
                "input": actual,
                "kind": kind,
                "pred": pred,
                "guard": guard,
                "mode": mode,
            }
            if len(out) % 64 == 0:
                print(part, len(out), round(time.process_time() - start, 1), flush=True)
    with dest.open("x") as f:
        json.dump({"design": spec, "data": out}, f)
    print("done", part, len(out), round(time.process_time() - start, 1), flush=True)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", type=Path)
    parser.add_argument("parts", nargs="+", choices=DEV + PARTS)
    args = parser.parse_args()
    engine = reader(args.work)
    validate(engine, LOCK)
    for part in args.parts:
        run(engine, args.work, part)
