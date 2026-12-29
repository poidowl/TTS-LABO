"""Freeze the model and decide from audio only. Do not read held transcripts."""

import argparse
import json
import os
import tempfile
from pathlib import Path

import resolve14
import run7
import run13
from corrupt import assignments, save
from dataset import sha
from pcm7 import precise
from run_panel import validate

HERE = Path(__file__).resolve().parent
FIELD = json.loads((HERE / "fields.json").read_text())["sets"]
CV = json.loads((HERE / "reserve.json").read_text())
SIZES = {
    "field14": FIELD["field14"]["clips"],
    "original": CV["clips"],
    "mixed": CV["clips"],
    "nonspeech": 104,
}
NOISE = 122914
PLANS = tuple(resolve14.METHODS)


def protocol():
    return {
        "methods": list(PLANS),
        "primary": "field14",
        "candidate": "R14",
        "baseline": "R13",
        "comparisons": [
            ["R10", "R10"],
            ["R12", "R10"],
            ["R13", "R12"],
            ["votes", "R12"],
            ["pause", "R12"],
            ["paired", "R12"],
            ["paired", "votes"],
            ["paired", "pause"],
            ["R14", "paired"],
            ["R14", "R13"],
            ["R14", "R12"],
            ["R14", "R10"],
        ],
        "sizes": SIZES,
        "references": {
            "field14": FIELD["field14"]["phones"],
            "original": CV["phones"],
            "mixed": CV["phones"],
            "nonspeech": 0,
        },
        "bootstrap": 20000,
        "seed": 122917,
        "noise_seed": NOISE,
        "snr_db": 10,
        "votes_sha256": "1cab25486a3f2dfb054eac8169de8110a015aee6e08c0718ff59ab7f804699c7",
        "files": {
            k: sha(HERE / k)
            for k in (
                "fields.json",
                "reserve.json",
                "reserve14.py",
                "holdout14.py",
                "votes14.py",
                "resolve14.py",
                "run14.py",
                "score14.py",
                "verify14.py",
                "../round13/sources13.py",
                "../round13/freeze.json",
            )
        },
    }


def checked():
    run13.checked()
    spec = protocol()
    if json.loads((HERE / "freeze.json").read_text()) != spec:
        raise ValueError("R14 experiment changed")
    return spec


def audio(folder, group, spec, tmp):
    if group == "nonspeech":
        yield from run7.items(None, group, spec, tmp)
        return
    n = spec["sizes"][group]
    digits = 4 if group.startswith("field") else 3
    paths = sorted((folder / "wavs").glob("*.wav"))
    if [p.name for p in paths] != [f"{i:0{digits}d}.wav" for i in range(n)]:
        raise ValueError("missing or extra recording")
    seed = spec["noise_seed"]
    kinds = assignments(n, seed) if group == "mixed" else [group] * n
    for i, (p, kind) in enumerate(zip(paths, kinds, strict=True)):
        h = sha(p)
        if group == "mixed":
            sr, samples = precise(p, kind, i, seed, spec["snr_db"])
            out = tmp / "input.wav"
            yield p.name, out, kind, h, save(out, sr, samples)
        else:
            yield p.name, p, kind, h, h


def header(group, spec, item):
    key, _, kind, src, h = item
    return {
        "protocol": spec,
        "key": key,
        "kind": kind,
        "group": group,
        "source": src,
        "input": h,
    }


def read(path, info):
    rec = json.loads(path.read_text())
    if any(rec[k] != v for k, v in info.items()) or set(rec) != set(info) | {
        "pred",
        "modes",
        "guard",
        "used",
    }:
        raise ValueError("stale prediction")
    for k in ("pred", "modes"):
        if list(rec[k]) != info["protocol"]["methods"]:
            raise ValueError("wrong method order")
    return rec


def execute(reader, out, spec, folders, recognize):
    for group, n in spec["sizes"].items():
        folder = out / group
        folder.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory() as tmp:
            for i, item in enumerate(audio(folders.get(group), group, spec, Path(tmp))):
                meta = header(group, spec, item)
                p = folder / f"{i:04d}.json"
                if p.exists():
                    read(p, meta)
                else:
                    pred, guard, modes, used = recognize(reader, item[1])
                    data = {
                        **meta,
                        "pred": pred,
                        "guard": guard,
                        "modes": modes,
                        "used": used,
                    }
                    with p.open("x") as f:
                        json.dump(data, f)
                if i % 20 == 0:
                    print(group, i + 1, flush=True)
        if len(list(folder.glob("*.json"))) != n:
            raise ValueError("wrong prediction count")
        print("finished", group, flush=True)


def predict(work, field, cv, out):
    spec = checked()
    if sha(work / "r14/votes.npz") != spec["votes_sha256"]:
        raise ValueError("wrong training votes")
    reader = resolve14.listen12.Reader12(work)
    validate(reader, run13.fe.LOCK)
    resolve14.attach(reader, work)
    execute(
        reader,
        out,
        spec,
        {"field14": field, "original": cv, "mixed": cv},
        resolve14.hear,
    )


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    for k in ("work", "field", "cv", "out"):
        ap.add_argument(k, type=Path)
    predict(**vars(ap.parse_args()))
