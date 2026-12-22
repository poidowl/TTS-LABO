"""Replay archived trials; validate PCM and codes and cross-check with a different ASR.
The old trial is immutable. No fitting and no promotion by recognition scores.
"""

import argparse
import base64
import hashlib
import importlib.metadata
import json
import os
import re
import subprocess
import sys
import unicodedata
from pathlib import Path

import numpy as np
import pykakasi
import vosk
from scipy.signal import resample_poly

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "algebra"))
from audit import digest
from io_local import fresh, read, save
from learn import phrases
from replay.readback import distance, unify
from report import load
from review import ROOT, signal


def simplify(text, reader):
    x = "".join(t["hira"] for t in reader.convert(unicodedata.normalize("NFKC", text)))
    return "".join(re.findall("[ぁ-ゖー]", x))


def check(study, scales, archive, vosdir, out):
    rows = load(archive)
    rules = study / "voice.laws.json"
    plan = read(archive / "plan.json")
    if (
        plan["model"] != digest(rules)
        or plan["scale"] != digest(scales)
        or plan["files"]["readings.txt"] != digest(ROOT / "readings.txt")
    ):
        raise ValueError("Inputs differ from the archived trial")
    lines = (ROOT / "readings.txt").read_text().splitlines()
    if lines != [t["text"] for t in rows]:
        raise ValueError("Incorrect test order or count")
    train = [
        " " + " ".join(unify([e["symbol"] for e in r])) + " "
        for r in phrases(read(study / "train/events.json"))
    ]
    dest = fresh(out)
    stamp = dict(
        archive=digest(archive / "results" / "done.json"),
        model=digest(rules),
        speech_model={
            str(p.relative_to(vosdir)): digest(p) for p in sorted(vosdir.rglob("*")) if p.is_file()
        },
        versions={x: importlib.metadata.version(x) for x in ("pykakasi", "vosk", "scipy", "numpy")},
        code=digest(__file__),
        exploratory=True,
    )
    save(dest / "plan.json", stamp)
    vosk.SetLogLevel(-1)
    model = vosk.Model(str(vosdir))
    reader = pykakasi.kakasi()
    args = ["node", ROOT / "review.mjs", rules, scales, ROOT / "readings.txt"]
    with subprocess.Popen(args, stdout=subprocess.PIPE) as proc:
        cache = {}
        count = 0
        unique = 0
        record = []
        for line in proc.stdout:
            data = json.loads(line)
            if "out" not in data:
                pcm = base64.b64decode(data["signal"], validate=True)
                key = hashlib.sha256(pcm).hexdigest()
                if key != rows[count]["cases"][data["name"]]["output"][data["route"]]["audio"]:
                    raise ValueError("PCM mismatch")
                if key not in cache:
                    x = np.pad(resample_poly(signal(pcm), 1, 3), 6000)
                    r = vosk.KaldiRecognizer(model, 16000)
                    r.SetWords(True)
                    r.AcceptWaveform(
                        np.clip(np.rint(x * 32768), -32768, 32767).astype("<i2").tobytes()
                    )
                    response = json.loads(r.FinalResult())
                    kana = simplify(response["text"], reader)
                    cache[key] = dict(asr=response, kana=kana, pcm=key)
                    unique += 1
                continue
            trial = data["out"]
            old = rows[count]
            if (trial["text"], trial["focus"], trial["reference"]) != (
                old["text"],
                old["focus"],
                old["reference"],
            ):
                raise ValueError("Reading or focus mismatch")
            ref = simplify(trial["text"], reader)
            if not ref or any(
                " " + " ".join(unify(trial["reference"])) + " " in seq for seq in train
            ):
                raise ValueError("A reading was present in the training transcript")
            case = dict(text=trial["text"], target=ref, cases={})
            for name, c in trial["cases"].items():
                case["cases"][name] = {}
                for route, y in c["output"].items():
                    if (y["audio"], y["code"]) != tuple(
                        old["cases"][name]["output"][route][k] for k in ("audio", "code")
                    ):
                        raise ValueError("Code or PCM changed")
                    row = cache[y["audio"]]
                    case["cases"][name][route] = dict(**row, edits=distance(ref, row["kana"]))
            count += 1
            record.append(case)
            cache = {}
            print(count, unique, flush=True)
        if proc.wait() or count != len(rows) or cache:
            raise ValueError("Incomplete archive")
        totals = {}
        for route in ("fs", "dm"):
            totals[route] = {}
            for name in record[0]["cases"]:
                answers = [f["cases"][name][route] for f in record]
                totals[route][name] = dict(
                    edits=sum(r["edits"] for r in answers),
                    empty=sum(not r["kana"] for r in answers),
                )
        save(
            dest / "results.json",
            dict(
                length=sum(len(q["target"]) for q in record),
                totals=totals,
                rows=record,
                unique=unique,
            ),
        )


if __name__ == "__main__":
    os.umask(0o077)
    p = argparse.ArgumentParser(description=__doc__)
    for k in ("study", "scales", "archive", "vosdir", "out"):
        p.add_argument(k, type=Path)
    check(**vars(p.parse_args()))
