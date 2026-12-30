"""Context control with labelled vowels from the 102 non-training JSUT clips."""

import argparse
import json
import os
import tempfile
from collections import Counter
from pathlib import Path

import bed13
import numpy as np
import run_fleurs as fe
from listen12 import Reader12
from scipy.io import wavfile
from stats5 import write_csv

SR = 48000
VOWELS = ("a", "i", "u", "e", "o")


def vowels(lines, length):
    previous = 0
    for line in lines:
        start, stop, lab = line.split()
        phone = lab.split("-", 1)[1].split("+", 1)[0]
        lo, hi = [int(x) * SR // 10**7 for x in (start, stop)]
        if lo != previous or hi <= lo or hi > length:
            raise ValueError("bad alignment")
        previous = hi
        if phone in VOWELS and hi - lo >= SR // 10:
            yield phone, lo, hi


def midpoint(sequence, a, b):
    """Compare the actual midpoint, not the closest matching label anywhere."""
    for s, i, j in sequence:
        if 2 * i * (SR // 100) <= a + b < 2 * j * (SR // 100):
            return s
    return None


def read_trial(reader, path):
    pred, guard, _mode, used = bed13.hear(reader, path, ("R12", "R13"), True)
    return pred, guard, used


def analyse(reader, source, temp):
    counts = {
        (v, k, m): Counter()
        for v in VOWELS
        for k in ("whole", "alone", "padded")
        for m in ("R12", "R13")
    }
    for i in [*range(1, 13), *range(37, 61), *range(157, 223)]:
        path = source / f"BASIC5000_{i:04d}.wav"
        sr, y = wavfile.read(path)
        if sr != SR or y.dtype != np.int16 or y.ndim != 1:
            raise ValueError("expected JSUT PCM16")
        whole = read_trial(reader, path)
        for v, a, b in vowels(
            path.with_suffix(".lab").read_text().splitlines(), len(y)
        ):
            for condition, pad in (("whole", None), ("alone", 0), ("padded", SR // 4)):
                if pad is None:
                    x, z = a, b
                    pred, guard, used = whole
                else:
                    clip = np.pad(y[a:b], pad)
                    x, z = pad, len(clip) - pad
                    wavfile.write(temp, sr, clip)
                    pred, guard, used = read_trial(reader, temp)
                for m, t in pred.items():
                    c = counts[v, condition, m]
                    c["labels"] += 1
                    c["low"] += guard == "low"
                    c["reject"] += guard not in ("pass", "retry")
                    c["empty"] += not any(s != "_" for s, _, _ in t)
                    c["adjusted"] += m in used
                    c["mid_hit"] += midpoint(t, x, z) == v
                    if pad is not None:
                        c["contains"] += any(s == v for s, _, _ in t)
                        c["exact"] += [s for s, _, _ in t if s != "_"] == [v]
        if i % 10 == 0:
            print("processed", i, flush=True)
    return [
        {
            "phone": v,
            "condition": k,
            "method": m,
            **{
                field: c.get(field, "")
                for field in (
                    "labels",
                    "low",
                    "reject",
                    "empty",
                    "adjusted",
                    "mid_hit",
                    "contains",
                    "exact",
                )
            },
        }
        for (v, k, m), c in counts.items()
    ]


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    for key in ("work", "source", "output"):
        ap.add_argument(key, type=Path)
    args = ap.parse_args()
    reader = Reader12(args.work)
    if json.loads(json.dumps(reader.design())) != json.loads(fe.LOCK.read_text()):
        raise ValueError("wrong models")
    with tempfile.TemporaryDirectory() as root:
        rows = analyse(reader, args.source, Path(root) / "vowel.wav")
    write_csv(args.output, rows)
