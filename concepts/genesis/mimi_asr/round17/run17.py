"""Freeze paired decisions before scoring. Local JSUT annotation used to construct
clips stays outside the decoder. No private PCM or transcript is published.
"""

import argparse
import json
import os
import tempfile
from pathlib import Path

import listen17
import run13
import run16
import scenes17 as sc
import trial15
from corrupt import save
from dataset import sha
from listen12 import Reader12
from run_panel import validate

HERE = Path(__file__).resolve().parent


def protocol(old, dev, new):
    seen = set()
    earlier = trial15.fingerprints(old, range(1, 583), seen)
    development = trial15.fingerprints(dev, trial15.PRIMARY, seen)
    frozen = json.loads((HERE.parent / "round15/freeze.json").read_text())
    if earlier != frozen["previous"] or development != frozen["new"]:
        raise ValueError("wrong earlier audio")
    return {
        "previous": earlier,
        "development": development,
        "fresh": trial15.fingerprints(new, sc.JSUT, seen),
        "methods": list(listen17.METHODS),
        "groups": list(sc.GROUPS),
        "count": sc.COUNT,
        "seed": sc.SEED,
        "primary": "mixed10",
        "comparison": ["R16", "R17"],
        "bootstrap": 20000,
        "files": {
            name: sha(HERE / name)
            for name in (
                "listen17.py",
                "scenes17.py",
                "run17.py",
                "score17.py",
                "verify17.py",
                "../round15/trial15.py",
                "../round16/freeze.json",
                "../round13/bed13.py",
                "../round07/background7.py",
                "../round12/listen12.py",
            )
        },
    }


def jobs(new, tmp):
    path = tmp / "scene.wav"
    lock = sha(HERE / "freeze.json")
    for i, (wav, _) in enumerate(trial15.files(new, sc.JSUT)):
        voice, phones = sc.extract(wav)
        variants, span = sc.scene(voice, i)
        for g in sc.GROUPS:
            full = g == "full"
            source = wav if full else path
            digest = sha(wav) if full else save(path, sc.SR, variants[g])
            meta = {"clip": i, "group": g, "lock": lock, "audio": digest}
            # Only the scorer uses the last two fields.
            yield source, meta, None if full or g == "bed" else span, phones


def filename(meta):
    return f"{meta['clip']:03d}-{meta['group']}.json"


def prediction(reader, path):
    results, _, c = listen17.decode(reader, path)
    return {
        "carrier": c is not None,
        "veto": results["R17"].guard == "no_residual_periodicity",
        "segments": {
            k: [[s, int(a), int(b)] for s, a, b in r.segments]
            for k, r in results.items()
        },
    }


def arguments(score=False):
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    for k in ("work", "old", "dev", "new", "out"):
        ap.add_argument(k, type=Path)
    if score:
        ap.add_argument("report", type=Path)
    args = ap.parse_args()
    run16.checked()
    if protocol(args.old, args.dev, args.new) != json.loads(
        (HERE / "freeze.json").read_text()
    ):
        raise ValueError("protocol or input changed")
    return args


def predict(args):
    reader = Reader12(args.work)
    validate(reader, run13.fe.LOCK)
    args.out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as temp:
        for path, meta, _, _ in jobs(args.new, Path(temp)):
            dest = args.out / filename(meta)
            if not dest.exists():
                result = prediction(reader, path)
                with dest.open("x") as f:
                    json.dump({"meta": meta, **result}, f, allow_nan=False)
            if json.loads(dest.read_text())["meta"] != meta:
                raise ValueError("wrong prediction")
            if meta["group"] == sc.GROUPS[-1] and meta["clip"] % 8 == 7:
                print(meta["clip"] + 1, "recordings complete", flush=True)


if __name__ == "__main__":
    predict(arguments())
