"""Freeze decisions without transcripts, then regenerate all inputs for scoring."""

import argparse
import json
import os
import tempfile
from dataclasses import asdict
from pathlib import Path

import ambient16 as amb
import decode16
import mix16
import run13
import run14
import voice16
from corrupt import save
from dataset import sha
from listen12 import Reader12
from run_panel import validate

HERE = Path(__file__).resolve().parent
SIZES = {
    "dev": 360,
    "ambient": 240,
    "field15": 200,
    "original": 118,
    "mixed": 118,
    "nonspeech": 104,
    "tone": 8,
    "pulse": 8,
    "both": 8,
}
SEED = 122919
METHODS = ("R13", "lag", "joint", "R16")


def protocol():
    return {
        "methods": list(METHODS),
        "primary": "ambient",
        "candidate": "R16",
        "baseline": "R13",
        "sizes": SIZES,
        "seed": SEED,
        "bootstrap": 20000,
        "snr_db": 10,
        "noise_seed": SEED,
        "refs": {
            "original": run14.CV["phones"],
            "mixed": run14.CV["phones"],
            "field15": run14.FIELD["field15"]["phones"],
        },
        "files": {
            k: sha(HERE / k)
            for k in (
                "voice16.py",
                "decode16.py",
                "ambient16.py",
                "mix16.py",
                "run16.py",
                "score16.py",
                "verify16.py",
                "../round14/freeze.json",
                "../round13/freeze.json",
            )
        },
    }


def checked():
    run14.checked()
    spec = protocol()
    if json.loads((HERE / "freeze.json").read_text()) != spec:
        raise ValueError("changed R16 trial")
    return spec


def inputs(g, spec, args, tmp):
    target = tmp / "recording.wav"
    if g in ("dev", "ambient"):
        for fold, k, p, s in amb.paths(
            args.ambient, [1, 2, 3] if g == "dev" else [4, 5]
        ):
            yield p.name, p, k, s, sha(p), fold
    elif g in ("tone", "pulse", "both"):
        for i in range(SIZES[g]):
            h = save(target, *mix16.artificial(g, i, SEED))
            yield str(i), target, g, str(i), h, 0
    elif g == "nonspeech":
        for key, p, k, _, h in run14.audio(None, g, spec, tmp):
            yield key, p, k, key, h, 0
    else:
        folder = args.field if g == "field15" else args.cv
        backgrounds = (
            mix16.assignment(args.ambient, SIZES[g], SEED) if g == "mixed" else None
        )
        for i, (key, p, _, src, h) in enumerate(
            run14.audio(folder, "original" if g == "mixed" else g, spec, tmp)
        ):
            if backgrounds is None:
                yield key, p, g, key, h, 0
            else:
                k, q, _ = backgrounds[i]
                save(target, *mix16.mixed(p, q, SEED * 10000 + i, spec["snr_db"]))
                yield key, target, k, key, src, 0


def jobs(g, spec, args):
    blocks = {}
    keys = set()
    with tempfile.TemporaryDirectory() as tmp:
        for i, (key, p, k, source, h, fold) in enumerate(
            inputs(g, spec, args, Path(tmp))
        ):
            if key in keys:
                raise ValueError("duplicate recording")
            keys.add(key)
            header = {
                "group": g,
                "clip": i,
                "key": key,
                "kind": k,
                "block": blocks.setdefault(source, len(blocks)),
                "source": h,
                "audio": sha(p),
                "fold": fold,
                "freeze": sha(HERE / "freeze.json"),
            }
            yield header, p, args.out / g / f"{i:04d}.json"
    if len(keys) != spec["sizes"][g]:
        raise ValueError("wrong group size")


def read(dst, header):
    rec = json.loads(dst.read_text())
    if rec["meta"] != header:
        raise ValueError("stale or mismatched prediction")
    evidence = (
        voice16.Evidence(**rec["features"]) if rec["features"] is not None else None
    )
    if rec["veto"] != [voice16.abstain(evidence, m) for m in METHODS]:
        raise ValueError("wrong gate decision")
    return rec


def predict(args, spec):
    reader = Reader12(args.work)
    validate(reader, run13.fe.LOCK)
    for g in args.groups or SIZES:
        (args.out / g).mkdir(parents=True, exist_ok=True)
        for meta, p, dst in jobs(g, spec, args):
            if not dst.exists():
                pred, _, _, _, e = decode16.decode(reader, p, audit=True)
                rec = {
                    "meta": meta,
                    "pred": pred,
                    "features": asdict(e) if e else None,
                    "veto": [voice16.abstain(e, m) for m in METHODS],
                }
                with dst.open("x") as f:
                    json.dump(rec, f, allow_nan=False)
            read(dst, meta)
        print(g, "predictions locked", flush=True)


def arguments(score=False):
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    for name in ("work", "field", "cv", "ambient", "out"):
        ap.add_argument(name, type=Path)
    if score:
        ap.add_argument("report", type=Path)
    else:
        ap.add_argument("--groups", nargs="+", choices=list(SIZES))
    args = ap.parse_args()
    amb.checked(args.ambient)
    return args


if __name__ == "__main__":
    predict(arguments(), checked())
