"""Separate calibration, playback and downstream changes in a 2 x 2 render.

Inputs are aligned, untrimmed f32 signals and ordinary KOE1 files.
The first character in the directory name toggles calibration. The
second toggles playback. A case has score.koe, raw.f32, level.f32 and out.f32.
"""
import argparse
import json
from pathlib import Path
import struct

import numpy as np

CASES = ("00", "01", "10", "11")
STAGES = ("raw", "level", "out")
FIELDS = {"pitch": (0, 2), "front": (2, 3), "depth": (3, 4),
          "body": (4, 32), "phase": (32, 40), "air": (40, 52)}


def load(path):
    folder = Path(path)
    data = (folder / "score.koe").read_bytes()
    if len(data) < 16:
        raise ValueError("missing KOE1 header")
    magic, version, rate, n, hop = struct.unpack_from("<4sHIIH", data)
    if (magic, version, rate, hop) != (b"KOE1", 1, 24000, 240):
        raise ValueError("expected 24 kHz KOE1 version 1")
    if not 0 < n <= 7_200_000 or len(data) != 16 + 52*((n+239)//240):
        raise ValueError("frame count mismatch")
    rows = np.frombuffer(data, "u1", offset=16).reshape(-1, 52)
    waves = {}
    for key in STAGES:
        p = folder / (key + ".f32")
        if p.stat().st_size != 4*n:
            raise ValueError("waveform duration differs from the score")
        x = np.fromfile(p, "<f4")
        if not np.isfinite(x).all():
            raise ValueError("nonfinite waveform")
        waves[key] = x
    return rows, waves


def measure(base, playback, calibration, both):
    """Compare the same signal across all four conditions on one clock."""
    signals = [np.asarray(x, dtype=float) for x in (base, playback, calibration, both)]
    a, b, c, d = signals
    if any(x.ndim != 1 or x.shape != a.shape or not x.size or not np.isfinite(x).all()
           for x in signals):
        raise ValueError("need four finite nonempty signals of equal length")
    delta = dict(playback=b-a, calibration=c-a, both=d-a,
                 calibration_at_new_playback=d-b, interaction=(d-c)-(b-a))
    return dict(samples=len(a), reference_energy=float(a@a),
                delta_energy={k: float(x@x) for k, x in delta.items()})


def support(v, reference, trial):
    """Count downstream changes outside the exact support of the raw edit."""
    unchanged = reference["raw"] == trial["raw"]
    uv = np.repeat(~v, 240)[:len(unchanged)]
    out = {}
    for key in STAGES:
        mask = reference[key] != trial[key]
        out[key] = dict(total=int(mask.sum()), outside_raw=int((mask & unchanged).sum()),
                        unvoiced=int((mask & uv).sum()))
    return out


def report(root):
    cases = [load(Path(root) / tag) for tag in CASES]
    rows, samples = zip(*cases)
    if len({len(x["raw"]) for x in samples}) != 1:
        raise ValueError("unequal timelines")
    if any(not np.array_equal(rows[i], rows[i+1]) for i in (0, 2)):
        raise ValueError("playback-only toggle changed the score")
    diff = rows[0] != rows[2]
    fields = {name: int(diff[:, i:j].sum()) for name, (i, j) in FIELDS.items()}
    voiced = rows[0][:, :2].any(1)
    energy = {key: measure(*(x[key] for x in samples)) for key in STAGES}
    return dict(score=dict(rows=int(diff.any(1).sum()), fields=fields),
                energy=energy,
                changes={k: support(voiced, samples[0], s)
                         for k, s in zip(CASES[1:], samples[1:])})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(report(args.root), indent=2, allow_nan=False))
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
