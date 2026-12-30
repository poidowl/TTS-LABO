"""Independent JSUT crops, digital padding, and matched non-speech controls.

Only scoring uses the known center phone. No IDs, reference sequences, or
acoustic measurements belong in the resulting report.
"""

import argparse
import hashlib
import json
import os
import tempfile
from collections import Counter, defaultdict
from pathlib import Path

import background7 as bg
import bed13
import numpy as np
import run13
import short15
from corrupt import CONTROL, background
from features import load
from listen12 import Reader12
from scipy.io import wavfile
from stats5 import write_csv
from vowels13 import midpoint

HERE = Path(__file__).resolve().parent
TABLE = "aff02d8de901ebb21f89941b8b57c956e956ecf76ac8e55bcb680de81f1ebfbc"
SR = 48000
PRIMARY = range(583, 711)
LEGACY = (*range(1, 13), *range(37, 61), *range(157, 223))
GROUPS = (*short15.VOWELS, "other", "pause")
METHODS = ("R13", "short")
CONDITIONS = ("alone", "padded")


def regions(lines, length):
    mark = 0
    for line in lines:
        t, u, lab = line.split()
        name = lab.split("-", 1)[1].split("+", 1)[0]
        a, b = [int(x) * SR // 10**7 for x in (t, u)]
        if a != mark or b <= a or b > length:
            raise ValueError("bad segment")
        if b - a >= SR // 10:
            if name in short15.VOWELS:
                group = name
            else:
                group = "pause" if name in ("sil", "pau", "sp", "_") else "other"
            yield a, b, group
        mark = b


def files(folder, ids):
    for i in ids:
        src = folder / f"BASIC5000_{i:04d}.wav"
        yield src, src.with_suffix(".lab")


def fingerprints(folder, ids, seen=None):
    old = set() if seen is None else seen
    total = hashlib.sha256()
    for wav, lab in files(folder, ids):
        raw = hashlib.sha256(wav.read_bytes()).digest()
        if raw in old:
            raise ValueError("duplicate recording")
        old.add(raw)
        total.update(raw)
        total.update(hashlib.sha256(lab.read_bytes()).digest())
    return total.hexdigest()


def lock(old, fresh):
    seen = set()
    return {
        "previous": fingerprints(old, range(1, 583), seen),
        "new": fingerprints(fresh, PRIMARY, seen),
        "model": TABLE,
        "noise_seed": 122918,
        "controls": list(CONTROL),
        "files": {
            name: hashlib.sha256((HERE / name).read_bytes()).hexdigest()
            for name in (
                "short15.py",
                "fit15.py",
                "trial15.py",
                "verify15.py",
                "../round13/freeze.json",
                "../round07/corrupt.py",
            )
        },
    }


def shots(reader, model, path):
    pred, guard, _, _ = bed13.hear(reader, path, ("R13",), True)
    baseline = pred["R13"]
    f, _ = bg.read_input(path)
    obs = short15.inspect(f, model) if 10 <= len(f["db"]) <= short15.SHORT else None
    corrected, _ = short15.rescue(f, guard, baseline, model)
    return (baseline, corrected), guard, obs


def count(out, group, clip, condition, path, samples, sr, lo, hi, reader, model):
    wavfile.write(path, sr, samples)
    pair, guard, obs = shots(reader, model, path)
    target = group if group in short15.VOWELS else None
    for method, tr in zip(METHODS, pair, strict=True):
        result = out[group, clip, condition, method]
        seq = [s for s, _, _ in tr if s != "_"]
        mid = midpoint(tr, lo, hi) if sr == SR else None
        result["trials"] += 1
        result["low"] += int(guard == "low")
        result["no_output"] += int(not seq)
        result["vowel_output"] += int(any(v in short15.VOWELS for v in seq))
        result["emissions"] += len(seq)
        result["mid_correct"] += int(target is not None and mid == target)
        result["exact"] += int(target is not None and seq == [target])
        result["short_enough"] += int(obs is not None)
        result["probe_correct"] += int(
            target is not None and obs is not None and obs.best == target
        )
        result["probe_vowel"] += int(obs is not None and obs.best in short15.VOWELS)


def noise(seed):
    # Same R7 families, fresh waveforms. Equal count per family and duration.
    for j, k in enumerate(CONTROL):
        for i in range(12):
            n = (10, 15, 20, 25)[i % 4] * 160
            # Claps need a 100 ms margin on each end in R7.
            # Center-crop a 300 ms realization for each short input.
            if k == "claps":
                a = background(k, 16000, 4800, seed + 100 * j + i)
                start = (4800 - n) // 2
                a = a[start : start + n]
            else:
                a = background(k, 16000, n, seed + 100 * j + i)
            yield (
                j * 12 + i,
                k,
                np.rint(a / max(np.max(abs(a)), 1e-8) * 15000).astype("<i2"),
            )


def collect(reader, model, source, ids, dest, seed):
    out = defaultdict(Counter)
    with tempfile.TemporaryDirectory() as d:
        path = Path(d) / "trial.wav"
        for clip, (wav, lab) in enumerate(files(source, ids)):
            sr, y = wavfile.read(wav)
            if sr != SR or y.dtype != np.int16 or y.ndim != 1:
                raise ValueError("expected mono PCM16")
            for a, b, group in regions(lab.read_text().splitlines(), len(y)):
                for cond, pad in zip(CONDITIONS, (0, SR // 4), strict=True):
                    count(
                        out,
                        group,
                        clip,
                        cond,
                        path,
                        np.pad(y[a:b], pad),
                        sr,
                        pad,
                        pad + b - a,
                        reader,
                        model,
                    )
            if (clip + 1) % 20 == 0:
                print(clip + 1, "source recordings", flush=True)
        if seed is not None:
            for i, k, y in noise(seed):
                count(out, "artificial", i, k, path, y, 16000, 0, len(y), reader, model)
    rows = [
        {"group": g, "clip": i, "condition": c, "method": m, **dict(v)}
        for (g, i, c, m), v in sorted(out.items())
    ]
    write_csv(dest, rows)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    for p in ("work", "old", "new", "output"):
        ap.add_argument(p, type=Path)
    ap.add_argument("--previous", action="store_true")
    args = ap.parse_args()
    spec = lock(args.old, args.new)
    if spec != json.loads((HERE / "freeze.json").read_text()):
        raise ValueError("changed test")
    run13.checked()
    reader = Reader12(args.work)
    if json.loads(json.dumps(reader.design())) != json.loads(run13.fe.LOCK.read_text()):
        raise ValueError("unexpected R12 tables")
    table = args.work / "r15/short.npz"
    if hashlib.sha256(table.read_bytes()).hexdigest() != TABLE:
        raise ValueError("wrong absolute table")
    model = load(table)
    short15.validate(model, reader.seed.labels)
    if args.previous:
        collect(reader, model, args.old, LEGACY, args.output, None)
    else:
        collect(reader, model, args.new, PRIMARY, args.output, spec["noise_seed"])


if __name__ == "__main__":
    os.umask(0o077)
    main()
