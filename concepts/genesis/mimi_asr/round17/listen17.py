"""Separately check residual periodicity and weight broadband interference.
Use one untrimmed recording throughout. No transcript, event boundary, or
clean reference is available to the recognizer.
"""

from dataclasses import dataclass

import background7 as bg
import bed13
import numpy as np
import voice16
from listen12 import evaluate
from scipy.ndimage import gaussian_filter1d, uniform_filter1d

METHODS = ("R16", "check_only", "weight_only", "R17")


@dataclass(frozen=True)
class Carrier:
    center_hz: float
    fraction: float
    steadiness: float
    residual_lag: float


@dataclass
class Result:
    segments: list
    guard: str
    mode: str
    adjusted: bool


def residual(p, j):
    """R16 lag statistic without votes from the persistent peak and its skirt."""
    power = p.sum(1)
    active = power > power.max() * 0.001
    scale = (
        uniform_filter1d(p, 37, axis=1).clip(0.0) + 0.0003 * power[:, None] + 1.0e-14
    )
    flat = p / scale
    flat[:, :6] = 0
    flat[:, max(0, j - 7) : j + 8] = 0
    ac = np.fft.irfft(flat, n=1024, axis=1)[:, 28:220] * 512
    ac /= np.maximum(flat.sum(1), 80)[:, None]
    ac *= 1.0 + 0.92 * (np.arange(28, 220) / 213) ** 1.8
    return float(uniform_filter1d(ac.max(1) * active, 5).max())


def carrier(x):
    """Mono 16 kHz, PCM16 units. Return None outside the narrow steady case."""
    if len(x) < voice16.MIN_SAMPLES:
        return None
    p = voice16.power_spectrum(np.asarray(x, dtype=float) / 32768.0)
    floor = np.quantile(p, 0.20, axis=0)
    mass = np.convolve(floor, np.ones(11), "same")
    j = int(mass.argmax())
    fraction = float(mass[j] / np.median(p, axis=0).sum().clip(1.0e-10))
    if fraction < 0.70:
        return None
    narrow = p[:, max(0, j - 5) : j + 6].sum(1)
    lo, hi = np.quantile(narrow, [0.15, 0.85])
    steadiness = float(lo / hi.clip(1.0e-10))
    if steadiness < 0.70 or lo < 0.03 * np.quantile(p.sum(1), 0.85):
        return None
    return Carrier(j * bg.SR / 1024, fraction, steadiness, residual(p, j))


def reweight(a, n):
    """Power gain within recognition only. Keep R13's floor as a lower bound."""
    broad = np.median(a["power"][:, 10:210], axis=1) / np.log(2.0)
    floor = np.maximum(3.0 * a["floor"][None, :], 4.0 * broad[:, None])
    gain = np.clip(1.0 - floor / a["power"].clip(1.0e-8), 0.0, 1.0) ** 0.7
    gain = gaussian_filter1d(np.maximum(gain, 0.03), 0.8, axis=0)
    return bg.measurements(bg.invert(a["z"] * gain, n) / 32768.0, bg.SR)


def decode(reader, path, methods=METHODS):
    if (
        not methods
        or len(set(methods)) != len(methods)
        or not set(methods) <= set(METHODS)
    ):
        raise ValueError("unknown, empty or duplicate method")
    f, x = bg.read_input(path)
    e = voice16.measure(x)
    if voice16.abstain(e):
        return (
            {k: Result([], "no_speech_evidence", "raw", False) for k in methods},
            e,
            None,
        )
    c = carrier(x) if e is not None and e.level_db > -48.0 else None
    h, guard, mode, a = bed13.route(f, x)
    cache = {}
    out = {}
    for k in methods:
        if c is not None and c.residual_lag < 0.32 and k in ("check_only", "R17"):
            out[k] = Result([], "no_residual_periodicity", "raw", False)
            continue
        # Never revive a veto or silently change R13's retry path.
        weight = (
            c is not None
            and guard == "pass"
            and a is not None
            and k in ("weight_only", "R17")
        )
        if weight not in cache:
            if weight:
                z, route = reweight(a, len(x)), "fixed"
            else:
                z, route = bed13.revise(h, mode, a, len(x), "R13")
            seg = [] if z is None else evaluate(reader, z, ("R12",), True, route)["R12"]
            cache[weight] = Result(seg, guard, route, z is not h)
        out[k] = cache[weight]
    return out, e, c
