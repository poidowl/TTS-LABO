"""Recognize over spectrally concentrated, persistent background energy.

The router has no hypotheses, transcript, clip ID, corpus, or position input.
R8 keeps the utterance guard. The decoder can revise individual pauses.
No adjusted waveform is returned to the user.
"""

from dataclasses import dataclass

import background7 as bg
import foreground8
import listen12
import numpy as np
from loop4 import low
from scipy.ndimage import gaussian_filter1d

BINS = 9
METHODS = ("R10", "R12", "fixed", "R13")


@dataclass(frozen=True)
class Bed:
    share: float
    persistence: float
    span: float


def evidence(a):
    """Use power in the strongest contiguous patch of the quiet spectrum."""
    if a is None:
        return None
    floor = np.maximum(a["floor"], 0.0)
    total = floor.sum()
    if total <= 0 or len(floor) < BINS:
        return None
    level = a["st"].sum(1)
    valid = level > level.max() * 1.0e-9
    if valid.sum() < 10:
        return None
    bands = np.convolve(floor, np.ones(BINS), mode="valid")
    i = np.argmax(bands)
    power = a["st"][valid, i : i + BINS].sum(1)
    lo, hi = np.quantile(power, [0.15, 0.85])
    if hi <= 0:
        return None
    return Bed(float(bands[i] / total), float(np.clip(lo / hi, 0, 1)), float(a["span"]))


def select(b):
    return b is not None and b.share >= 0.30 and b.persistence >= 0.25 and b.span < 26.0


def adjusted(a, n):
    """Soft power weighting. Use the same spectrum, inverse and window as R7."""
    ratio = a["power"] / a["floor"].clip(1.0e-8)
    gain = np.clip(1.0 - 3.0 / ratio.clip(0.02), 0.0, 1.0) ** 0.70
    gain = gaussian_filter1d(np.maximum(gain, 0.03), 0.8, axis=0)
    return bg.measurements(bg.invert(a["z"] * gain, n) / 32768.0, bg.SR)


def route(f, samples):
    h, guard, mode = foreground8.process(f, samples)
    if guard != "pass":
        return h, guard, mode, None
    a = bg.analyse(samples)
    return h, guard, mode, a if select(evidence(a)) else None


def revise(h, mode, a, n, variant):
    if variant not in ("R13", "fixed"):
        raise ValueError("unknown correction")
    if a is None or (variant == "fixed" and mode == "fixed"):
        return h, mode
    if variant == "R13":
        z = adjusted(a, n)
    else:
        z = bg.measurements(bg.weight(a, n, "fixed"), bg.SR)
    if low(z):
        return h, mode
    return z, "fixed"


def hear(reader, path, methods=METHODS, trace=False):
    if (
        not methods
        or not set(methods) <= set(METHODS)
        or len(set(methods)) != len(methods)
    ):
        raise ValueError("unknown, empty, or duplicate method")
    f, x = bg.read_input(path)
    h, guard, mode, a = route(f, x)
    chosen = {}
    for m in methods:
        z, route_mode = (
            (h, mode) if m in ("R10", "R12") else revise(h, mode, a, len(x), m)
        )
        chosen[m] = (z, route_mode, "R10" if m == "R10" else "R12")
    groups = {}
    for m, (z, r, base) in chosen.items():
        groups.setdefault(id(z), []).append(m)
    decoded = {}
    for names in groups.values():
        z, r, _ = chosen[names[0]]
        unique = tuple(dict.fromkeys(chosen[m][2] for m in names))
        if z is not None:
            pred = listen12.evaluate(reader, z, unique, trace, r)
        else:
            pred = {m: [] for m in unique}
        for m in names:
            decoded[m] = pred[chosen[m][2]]
    return (
        {m: decoded[m] for m in methods},
        guard,
        {m: chosen[m][1] for m in methods},
        [m for m in methods if chosen[m][0] is not h],
    )
