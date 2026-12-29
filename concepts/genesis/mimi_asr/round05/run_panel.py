"""Decode one frozen panel from WAV files only. Keep the output private."""

import argparse
import json
import os
import time
from pathlib import Path

from listen5 import PLANS, Reader, digest

ROOT = Path(__file__).resolve().parent
DEV = ["tune5", "cvdev", "multi", "dev"]


def source(panels, group):
    return (
        panels / group
        if group in json.loads((ROOT / "splits.json").read_text())["panels"]
        else Path("..") / group
    )


def run(reader, methods, panels, out, group):
    base = source(panels, group)
    files = sorted((base / "wavs").glob("*.wav"))
    if not files:
        raise ValueError("empty panel")
    dest = out / (group + ".json")
    if dest.exists():
        raise FileExistsError(dest)
    start = time.process_time()
    records = {}
    for path in files:
        records[path.name] = {
            "wav_sha256": digest(path),
            "pred": reader.listen(path, methods),
        }
    elapsed = time.process_time() - start
    with dest.open("x") as fp:
        json.dump({"design": reader.design(), "data": records}, fp)
    print(group, len(files), "CPU seconds", round(elapsed, 2), flush=True)


def validate(reader, spec):
    frozen = json.loads(spec.read_text())
    actual = json.loads(json.dumps(reader.design()))
    if frozen != actual:
        raise ValueError("model or settings changed relative to freeze")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", type=Path)
    parser.add_argument("panels", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("groups", nargs="+")
    args = parser.parse_args()
    os.umask(0o077)
    args.out.mkdir(parents=True, exist_ok=True)
    engine = Reader(args.model)
    validate(engine, ROOT / "freeze.json")
    for group in args.groups:
        if (
            group
            not in DEV + [engine.design()["benchmark"]] + engine.design()["diagnostics"]
        ):
            parser.error("group is outside the preregistered experiment")
        run(engine, list(PLANS), args.panels, args.out, group)
