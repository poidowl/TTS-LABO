"""Reproduce the R17 gate failure by changing only silent samples on the old 64."""

import argparse
import sys
from collections import Counter
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path[:0] = [str(ROOT / f"round{i:02}") for i in range(17, 2, -1)]
import background7 as bg
import bed13
import listen17
import scenes17
import voice16
from loop4 import low
from stats5 import write_csv


def resize(y, bounds, seconds):
    """Same speech, same sample offset within a 10 ms hop, different zero padding."""
    a, b = bounds
    n = seconds * bg.SR
    start = ((n - (b - a)) // 320) * 160 + a % 160
    if start < 0 or start + b - a > n or np.any(y[:a]) or np.any(y[b:]):
        raise ValueError("would lose audio")
    return np.pad(y[a:b], (start, n - start - (b - a)))


def gate(y):
    x = y.astype(float)
    f = bg.measurements(x / 32768.0, bg.SR)
    e = voice16.measure(x)
    if voice16.abstain(e):
        return "speech_veto", low(f)
    c = listen17.carrier(x) if e is not None and e.level_db > -48 else None
    if c is not None and c.residual_lag < 0.32:
        return "carrier_veto", low(f)
    _, guard, _, _ = bed13.route(f, x)
    return guard, low(f)


def measure(folder):
    result = {s: Counter() for s in (1, 2, 3, 5, 8)}
    for i, number in enumerate(scenes17.JSUT):
        v, _ = scenes17.extract(folder / f"BASIC5000_{number:04d}.wav")
        parts, bounds = scenes17.scene(v, i)
        y = parts["quiet"]
        base, raw = gate(y)
        for sec, c in result.items():
            guard, first = (base, raw) if sec == 5 else gate(resize(y, bounds, sec))
            c[guard] += 1
            c["initial_low"] += int(first)
            c["relieved"] += int(base == "low" and guard in ("retry", "pass"))
    rows = []
    for s, c in result.items():
        row = {"seconds": s, "clips": len(scenes17.JSUT)}
        row.update(
            {
                k: c[k]
                for k in (
                    "initial_low",
                    "pass",
                    "retry",
                    "low",
                    "speech_veto",
                    "carrier_veto",
                    "relieved",
                )
            }
        )
        if (
            sum(row[k] for k in ("pass", "retry", "low", "speech_veto", "carrier_veto"))
            != row["clips"]
        ):
            raise ValueError("unexpected routing")
        rows.append(row)
    return rows


if __name__ == "__main__":
    import hashlib
    import json

    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("j3", type=Path)
    cli.add_argument("output", type=Path)
    args = cli.parse_args()
    chain = hashlib.sha256()
    for n in scenes17.JSUT:
        for ext in ("wav", "lab"):
            chain.update(
                hashlib.sha256(
                    (args.j3 / f"BASIC5000_{n:04d}.{ext}").read_bytes()
                ).digest()
            )
    if (
        chain.hexdigest()
        != json.loads((ROOT / "round17/freeze.json").read_text())["fresh"]
    ):
        raise ValueError("wrong JSUT development input")
    write_csv(args.output, measure(args.j3))
