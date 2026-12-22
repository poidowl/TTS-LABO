"""Freeze, then run a paired kana read-back once. Never trains the controller."""

import argparse
import base64
import hashlib
import io
import json
import os
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np
from scipy.signal import resample_poly

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent / "algebra"))
from audit import digest, fingerprint
from io_local import fresh, read, save
from labels import Annotator, anchors
from replay.readback import distance, unify


def freeze(rules, units, ctc):
    return dict(
        core=fingerprint(),
        files={
            k: digest(ROOT / k)
            for k in [
                "readings.txt",
                "mind.mjs",
                "voice.mjs",
                "stories.mjs",
                "run.mjs",
                "review.mjs",
                "review.py",
            ]
        },
        model=digest(rules),
        scale=digest(units),
        ctc=digest(ctc / "phoneme_ctc.onnx"),
        names=digest(ctc / "vocab.json"),
        purpose="Readback only. Not a measure of attention, intent, naturalness or appeal.",
    )


def signal(raw):
    with wave.open(io.BytesIO(raw)) as f:
        assert [f.getnchannels(), f.getsampwidth(), f.getframerate()] == [1, 2, 48000]
        return np.frombuffer(f.readframes(f.getnframes()), "<i2").astype(float) / 32768


def inspect(raw, ann):
    x = signal(raw)
    u = np.pad(resample_poly(x, 1, 3), 6000)
    return dict(
        rms=10 * np.log10(np.mean(x * x)),
        raw=[p["symbol"] for p in anchors(ann.logits(u), ann.names)],
        norm=[p["symbol"] for p in anchors(ann.logits(u, True), ann.names)],
    )


def record(rules, units, ctc, out):
    plan = read(out / "plan.json")
    if freeze(rules, units, ctc) != plan:
        raise ValueError("Frozen inputs have changed")
    run = fresh(out / "results")
    ann = Annotator(ctc)
    results = []
    cmd = ["node", ROOT / "review.mjs", rules, units, ROOT / "readings.txt"]
    with subprocess.Popen(cmd, stdout=subprocess.PIPE) as p:
        cache = {}
        for line in p.stdout:
            ev = json.loads(line)
            if "out" not in ev:
                raw = base64.b64decode(ev["signal"], validate=True)
                k = hashlib.sha256(raw).hexdigest()
                if k not in cache:
                    cache[k] = inspect(raw, ann)
                continue
            data = ev["out"]
            ref = unify(data["reference"])
            for case in data["cases"].values():
                for r in case["output"].values():
                    r.update(cache[r["audio"]])
                    for kind in ("raw", "norm"):
                        r[kind + "_edits"] = distance(ref, unify(r[kind]))
            results.append(data)
            save(run / f"{len(results):02d}.json", data)
            print(len(results), len(cache), flush=True)
            cache = {}
        if p.wait() or cache:
            raise ValueError("Incomplete render")
    if len(results) != len((ROOT / "readings.txt").read_text().splitlines()):
        raise ValueError("Incomplete readings")
    if freeze(rules, units, ctc) != plan:
        raise ValueError("Inputs changed during measurement")
    save(
        run / "done.json",
        dict(
            plan=digest(out / "plan.json"),
            files={p.name: digest(p) for p in sorted(run.glob("*.json"))},
        ),
    )


if __name__ == "__main__":
    os.umask(0o077)
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("action", choices=("freeze", "run"))
    for name in ("rules", "units", "ctc", "out"):
        cli.add_argument(name, type=Path)
    a = cli.parse_args()
    if a.action == "freeze":
        save(fresh(a.out) / "plan.json", freeze(a.rules, a.units, a.ctc))
    else:
        record(a.rules, a.units, a.ctc, a.out)
