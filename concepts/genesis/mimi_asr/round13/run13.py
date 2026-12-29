"""Predict on held-out audio and on replay controls. WAV is the only model input."""

import argparse
import json
import os
import tempfile
from pathlib import Path

import bed13
import panels10
import run_fleurs as fe
import verify12
from dataset import sha
from run_panel import validate

HERE = Path(__file__).resolve().parent
RESERVE = json.loads((HERE / "reserve.json").read_text())
SIZES = {
    "dev13": RESERVE["clips"],
    "fleurs": fe.SPLIT["clips"],
    "original": 224,
    "mixed": 224,
    "nonspeech": 104,
}


def protocol():
    return {
        "methods": list(bed13.METHODS),
        "comparison": ["R13", "R12", "R10"],
        "primary": "dev13",
        "corpus": "FLEURS ja_jp dev",
        "safety": ["original", "mixed", "nonspeech"],
        "seed": 122915,
        "samples": 20000,
        "files": {
            f: sha(HERE / f)
            for f in (
                "bed13.py",
                "run13.py",
                "score13.py",
                "verify13.py",
                "reserve13.py",
                "reserve.json",
                "../round12/freeze.json",
                "../fleurs/split.json",
            )
        },
    }


def checked():
    verify12.sources()
    spec = protocol()
    if spec != json.loads((HERE / "freeze.json").read_text()):
        raise ValueError("R13 conditions changed")
    return spec


def items(work, part, wavs, tmp):
    if part in ("fleurs", "dev13"):
        names = sorted(wavs.glob("*.wav"))
        if [p.name for p in names] != [f"{i:04d}.wav" for i in range(SIZES[part])]:
            raise ValueError("wrong recording list")
        for p in names:
            h = sha(p)
            yield p.name, p, part, h, h
    else:
        yield from panels10.items(work, part, verify12.design(), tmp)


def predict(work, out, part, wavs=None):
    if (part in ("fleurs", "dev13")) != (wavs is not None):
        raise ValueError("provide a WAV directory only for FLEURS")
    spec = checked()
    reader = bed13.listen12.Reader12(work)
    validate(reader, fe.LOCK)
    folder = out / part
    folder.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for i, (key, p, kind, src, h) in enumerate(items(work, part, wavs, Path(tmp))):
            dest = folder / f"{i:04d}.json"
            header = {
                "protocol": spec,
                "key": key,
                "kind": kind,
                "part": part,
                "source": src,
                "input": h,
            }
            if dest.exists():
                saved = json.loads(dest.read_text())
                if (
                    any(saved[k] != v for k, v in header.items())
                    or list(saved["pred"]) != spec["methods"]
                ):
                    raise ValueError("stale recording")
                continue
            pred, guard, modes, used = bed13.hear(reader, p)
            record = {
                **header,
                "guard": guard,
                "pred": pred,
                "modes": modes,
                "used": used,
            }
            with dest.open("x") as f:
                json.dump(record, f)
            if i % 20 == 0:
                print(part, i + 1, flush=True)
    if len(list(folder.glob("*.json"))) != SIZES[part]:
        raise ValueError("wrong file count")
    print("finished", part, flush=True)


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("work", type=Path)
    ap.add_argument("out", type=Path)
    ap.add_argument("part", choices=list(SIZES))
    ap.add_argument("wavs", nargs="?", type=Path)
    predict(**vars(ap.parse_args()))
