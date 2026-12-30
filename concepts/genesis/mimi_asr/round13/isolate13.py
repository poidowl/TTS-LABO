"""Replay R12 on unchanged PCM drawn from its own repeated spans.

This is a post-hoc context intervention. There are no non-speech or phone
labels at these locations. Intervals and the peak band are descriptive.
"""

import argparse
import json
import os
import tempfile
from itertools import groupby
from pathlib import Path

import numpy as np
import run_fleurs as fe
from dataset import sha
from listen12 import Reader12
from scipy.io import wavfile
from scipy.signal import welch
from stats5 import write_csv
from timeline13 import request, runs


def regions(trace):
    expected = list(runs(trace))
    kept = (t for t in trace if t[0] != "_")
    selected = (list(g) for key, g in groupby(kept, key=lambda t: t[0]) if key == "a")
    for r, group in zip(expected, (g for g in selected if len(g) >= 20), strict=True):
        a, b = group[0][1], group[-1][2]
        if len(group) != r["n"] or b - a != r["frames"]:
            raise ValueError("mismatched span")
        yield a, b, len(group)


def extract(pcm, start, stop, trim):
    if (
        pcm.dtype != np.int16
        or pcm.ndim != 1
        or trim < 0
        or not 0 <= start < stop <= len(pcm) // 160
    ):
        raise ValueError("expected 16 kHz mono PCM16 with valid timeline")
    lo, hi = (start + trim) * 160, (stop - trim) * 160
    if hi - lo < 4096:
        raise ValueError("too short for fixed spectral window")
    return pcm[lo:hi]


def clustered(x):
    _, p = welch(x.astype(float), fs=16000, nperseg=4096, detrend=False)
    return bool(261 <= np.argmax(p) <= 263)


def summarise(rows, trim):
    if not rows:
        raise ValueError("no spans")
    return {
        "trim_ms": 10 * trim,
        "clips": len({r[0] for r in rows}),
        "spans": len(rows),
        "original_a": sum(r[1] for r in rows),
        "peak_261_263": sum(r[2] for r in rows),
        "clips_with_peak": len({r[0] for r in rows if r[2]}),
        "low": sum(r[3] == "low" for r in rows),
        "other_rejected": sum(r[3] not in ("low", "pass", "retry") for r in rows),
        "accepted": sum(r[3] in ("pass", "retry") for r in rows),
        "empty": sum(not r[4] for r in rows),
        "isolated_phones": sum(len(r[4]) for r in rows),
        "isolated_a": sum(r[4].count("a") for r in rows),
    }


def survey(reader, wavs, pred, local, temp):
    rows = {0: [], 12: []}
    for i, rec, methods in request(pred):
        if "R12" not in methods:
            continue
        src = wavs / rec["file"]
        item = json.loads((local / f"{i:04d}.json").read_text())
        tr = item["timeline"]["R12"]
        if (
            sha(src) != rec["input"]
            or any(item[k] != rec[k] for k in ("guard", "mode", "input"))
            or list(item["timeline"]) != methods
            or [s for s, _, _ in tr if s != "_"] != rec["pred"]["R12"]
        ):
            raise ValueError("bad replay")
        sr, pcm = wavfile.read(src)
        if sr != 16000 or not tr or tr[-1][2] != len(pcm) // 160:
            raise ValueError("incompatible time base")
        spans = list(regions(tr))
        if not spans:
            raise ValueError("missing repeat")
        for start, stop, count in spans:
            for trim, results in rows.items():
                x = extract(pcm, start, stop, trim)
                wavfile.write(temp, sr, x)
                rate, copy = wavfile.read(temp)
                if rate != sr or copy.dtype != pcm.dtype or not np.array_equal(copy, x):
                    raise ValueError("PCM changed")
                y, guard, _ = reader.hear(temp, ("R12",))
                results.append((i, count, clustered(x), guard, y["R12"]))
    return [summarise(v, k) for k, v in rows.items()]


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    for k in ("work", "wavs", "pred", "local", "dest"):
        ap.add_argument(k, type=Path)
    args = ap.parse_args()
    reader = Reader12(args.work)
    if json.loads(json.dumps(reader.design())) != json.loads(fe.LOCK.read_text()):
        raise ValueError("wrong models")
    with tempfile.TemporaryDirectory() as root:
        data = survey(
            reader, args.wavs, args.pred, args.local, Path(root) / "segment.wav"
        )
    write_csv(args.dest, data)
