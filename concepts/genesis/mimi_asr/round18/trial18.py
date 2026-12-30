"""Freeze inputs and rules, predict from PCM only, then count matched edits."""

import argparse
import hashlib
import json
import os
import struct
import subprocess
import sys
import tempfile
from importlib.metadata import version
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
TINY = ROOT / "baselines/tinyasr"
sys.path[:0] = (
    [str(TINY), str(ROOT / "fleurs"), str(ROOT)]
    + [str(ROOT / f"round{i:02}") for i in range(17, 2, -1)]
    + [str(ROOT / "round03/cv22")]
)
import ambient16
import corrupt
import hear
import listen18
import scenes17
import trial15
from pair import count, load, read_csv, reading, require, sha
from score import fold
from stats5 import write_csv

SEED = 122921
NEW = range(775, 839)
PANELS = {
    "development": 64,
    "quiet": 64,
    "long": 64,
    "floor": 64,
    "bed": 64,
    "ambient": 240,
    "artificial": 104,
    "cv": 56,
}
METHODS = ("R17", "local", "R18", "ja-Kana")


def cv_inputs(p):
    for folder, spec in [
        (
            p.work / "reserve9/reserveC",
            load(ROOT / "round09/reserves.json")["panels"]["reserveC"],
        ),
        (p.cvd, load(ROOT / "round14/reserve.json")),
    ]:
        for k in ("phones", "references"):
            require(
                sha(folder / (k + ".json")) == spec[k + "_sha256"],
                "CV metadata changed",
            )
        refs = load(folder / "references.json")
        for key, phones in sorted(load(folder / "phones.json").items()):
            path = folder / "wavs" / key
            require(sha(path) == refs[key]["sha256"], "CV audio changed")
            rate, y = wavfile.read(path)
            require(rate == 16000 and y.ndim == 1 and y.dtype == np.int16, "CV format")
            if len(y) <= 41600:
                yield np.pad(y, (192000, 288000 - len(y))), fold(phones)


def place(y, n=80000):
    """Use a fixed offset, leaving silence on both sides."""
    x = np.rint(y * min(1.0, 11500 / max(1.0, np.max(abs(y))))).astype("<i2")
    return np.pad(x, (20000, n - len(x) - 20000))


def jobs(p, group):
    if group == "cv":
        yield from cv_inputs(p)
    elif group == "ambient":
        for _, _, path, _ in ambient16.paths(p.ambient, [4, 5]):
            rate, x = ambient16.read(path)
            y = resample_poly(x.astype(float), 16000, rate)
            a = min(max(0, int(abs(y).argmax()) - 3200), len(y) - 6400)
            yield place(y[a : a + 6400]), []
    elif group == "artificial":
        for j, k in enumerate(corrupt.CONTROL):
            for i in range(8):
                y = corrupt.background(k, 16000, 3600 + i * 400, SEED + 8 * j + i)
                yield place(y * 4000 / max(1.0e-9, np.max(abs(y)))), []
    else:
        dev = group == "development"
        for i, (w, _) in enumerate(
            trial15.files(p.j3 if dev else p.j4, scenes17.JSUT if dev else NEW)
        ):
            voice, ph = scenes17.extract(w)
            parts, _ = scenes17.scene(voice, i if dev else i + 64)
            y = parts["quiet"]
            if group == "bed":
                yield parts["bed"], []
                continue
            if group == "long":
                y = np.pad(y, (24000, 24000))
            elif group == "floor":
                rng = np.random.default_rng(SEED + i)
                floor = np.rint(rng.normal(0, 2, len(y))).astype("<i2")
                y = y + floor
            yield y, ph


def protocol(p):
    expected = load(ROOT / "round17/freeze.json")
    seen = set()
    for folder, ids, name in (
        (p.j1, range(1, 583), "previous"),
        (p.j2, trial15.PRIMARY, "development"),
        (p.j3, scenes17.JSUT, "fresh"),
    ):
        require(
            trial15.fingerprints(folder, ids, seen) == expected[name],
            "JSUT inputs changed",
        )
    fresh = trial15.fingerprints(p.j4, NEW, seen)
    ambient16.checked(p.ambient)
    require(version("pyopenjtalk-plus") == "0.4.1.post11", "wrong G2P")
    require(
        sha(p.tiny / "src/bin/eval.rs") == sha(TINY / "eval.rs"), "different runner"
    )
    for item in read_csv(TINY / "table-sizes.csv"):
        if item["model"] == "TinyASR":
            require(
                sha(p.tiny / "models" / item["part"]) == item["sha256"], "wrong weights"
            )
    inputs = {}
    for g, n in PANELS.items():
        h = hashlib.sha256()
        samples = 0
        for x, _ in jobs(p, g):
            require(x.dtype == np.dtype("<i2") and x.ndim == 1, "expected PCM16")
            h.update(hashlib.sha256(x.tobytes()).digest())
            samples += 1
        require(samples == n, "wrong size")
        inputs[g] = h.hexdigest()
    return {
        "new": fresh,
        "inputs": inputs,
        "panels": PANELS,
        "seed": SEED,
        "methods": list(METHODS),
        "primary": "quiet",
        "comparison": ["R17", "R18"],
        "bootstrap": 20000,
        "files": {
            name: sha(ROOT / name)
            for name in (
                "round18/listen18.py",
                "round18/trial18.py",
                "round17/listen17.py",
                "round17/scenes17.py",
                "round16/voice16.py",
                "round13/bed13.py",
                "round08/foreground8.py",
                "round04/loop4.py",
                "round07/corrupt.py",
                "round03/score.py",
                "baselines/tinyasr/pair.py",
                "baselines/tinyasr/eval.rs",
                "baselines/tinyasr/table-sizes.csv",
            )
        },
    }


def predict(p, g, reader):
    dst = p.out / (g + ".jsonl")
    temp = dst.with_suffix(".partial")
    require(not dst.exists(), "predictions already sealed")
    with (
        tempfile.TemporaryDirectory() as folder,
        temp.open("w", encoding="utf8") as fp,
        subprocess.Popen(
            ["target/release/eval", "ja-Kana"],
            cwd=p.tiny,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
        ) as proc,
    ):
        path = Path(folder) / "one.wav"
        for x, _ in jobs(p, g):
            audio = corrupt.save(path, 16000, x)
            results, _, _, check = listen18.decode(reader, path, control=True)
            seq = {
                k: fold([s for s, _, _ in results[k].segments]) for k in METHODS[:-1]
            }
            proc.stdin.write(
                struct.pack("<I", len(x)) + (x.astype("<f4") / 32768).tobytes()
            )
            proc.stdin.flush()
            line = proc.stdout.readline()
            require(line.endswith(b"\n") and b"\t" not in line, "missing output")
            seq["ja-Kana"] = line[:-1].decode("utf8")
            reason = results["R17"].guard
            decision = (
                "absent"
                if check is None
                else "accept"
                if check.supported
                else "decline"
            )
            print(
                json.dumps([audio, reason, decision, seq], ensure_ascii=False),
                file=fp,
                flush=True,
            )
        proc.stdin.write(bytes(4))
        proc.stdin.close()
        require(not proc.stdout.read() and proc.wait() == 0, "invalid TinyASR exit")
    temp.rename(dst)
    print(g, "sealed", flush=True)


def score(p):
    rows = []
    for g in PANELS:
        with (
            (p.out / (g + ".jsonl")).open(encoding="utf8") as f,
            tempfile.TemporaryDirectory() as d,
        ):
            for i, ((x, ref), line) in enumerate(zip(jobs(p, g), f, strict=True)):
                audio, guard, decision, pred = json.loads(line)
                require(
                    audio == corrupt.save(Path(d) / "one.wav", 16000, x), "PCM changed"
                )
                require(list(pred) == list(METHODS), "methods")
                require(
                    pred["R18"] == pred["local" if decision == "accept" else "R17"],
                    "switch",
                )
                require(
                    pred["R17"] == pred["local"]
                    or (guard == "low" and not pred["R17"] and decision != "absent"),
                    "changed outside scope",
                )
                for k, h in pred.items():
                    seq = reading(h) if k == "ja-Kana" else h
                    rows.append(
                        dict(**count(g, i, k, ref, seq), guard=guard, decision=decision)
                    )
    write_csv(p.out / "rows.csv", rows)


def main():
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("action", choices=["freeze", "predict", "score"])
    ap.add_argument("config", type=Path)
    ap.add_argument("groups", nargs="*")
    args = ap.parse_args()
    p = argparse.Namespace(
        **{k: Path(v).resolve() for k, v in load(args.config).items()}
    )
    require(not p.out.is_relative_to(ROOT.parents[2]), "select private directory")
    p.out.mkdir(exist_ok=True)
    frozen = protocol(p)
    if args.action == "freeze":
        with (p.out / "freeze.json").open("x") as fp:
            print(json.dumps(frozen, indent=2), file=fp)
        return
    require(frozen == load(HERE / "freeze.json"), "changed design")
    if args.action == "predict":
        reader = hear.reader(p.r3, p.work, "R17")
        for g in args.groups or PANELS:
            require(g in PANELS, "bad panel")
            predict(p, g, reader)
    else:
        require(
            not args.groups and all((p.out / (g + ".jsonl")).is_file() for g in PANELS),
            "finish all panels",
        )
        score(p)


if __name__ == "__main__":
    main()
