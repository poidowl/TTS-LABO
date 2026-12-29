"""Distinguish small dynamic range from absence of changing spectral structure.

All choices are based on one PCM recording. Filtering is for feature extraction.
The observed mel motion and effective dimension are never retained on disk.
"""

from dataclasses import dataclass

import background7 as bg
import numpy as np
from scipy.ndimage import uniform_filter1d
from vane.vane import measure


@dataclass(frozen=True)
class Movement:
    similarity: float
    dim10: float
    dim50: float
    concentrated: float
    treble: float


def movement(mel):
    """Lower-tail shape similarity, local rank and frequency occupancy."""
    d, valid = measure(mel)
    if valid.sum() < 32:
        return None
    power = mel.sum(1)
    active = (power >= power.max() * 0.001) & (power > 0)
    use = active[5:] & active[:-5]
    if use.sum() < 16:
        return None
    shares = mel / power.clip(1e-12)[:, None]
    sm = uniform_filter1d(np.sqrt(shares), 5, axis=0)
    sm /= np.linalg.norm(sm, axis=1)[:, None].clip(1e-10)
    overlap = (sm[5:] * sm[:-5]).sum(1)
    q = np.quantile(overlap[use], 0.04)
    lo, median = np.quantile(d[valid], [0.1, 0.5])
    top_two = np.sort(shares[valid], axis=1)[:, -2:].sum(1)
    high = shares[valid, 11:].sum(1)
    return Movement(q, lo, median, np.quantile(top_two, 0.1), np.quantile(high, 0.95))


def reject(v):
    """Require spectral persistence for diffuse noise and concentration for tones."""
    if v is None:
        return None
    if v.similarity > 0.9 and v.dim10 > 3.0:
        return "diffuse"
    if v.concentrated > 0.75 and v.dim50 < 1.48:
        return "tone"
    if v.similarity > 0.90 and v.treble < 0.025 and v.dim50 > 2.0:
        return "rumble"
    if v.similarity > 0.945:
        return "steady"
    return None


def entropy(a):
    parts = a["floor"] / a["floor"].sum()
    return float(-np.sum(parts * np.log(parts.clip(1e-9))))


def mode(a):
    """Do not infer broadband level changes from a handful of narrow peaks."""
    if a is None or a["span"] > 26:
        return "raw"
    broad = a["typical"] < 7.1 and entropy(a) > 4.6
    if a["spread"] > 0.45 and not (broad and a["motion"] > 4.5):
        return "raw"
    return "tracking" if broad and a["motion"] > 4.5 else "fixed"


def retry(f, x, a):
    """On a low-dynamic-range input, require two checks in succession."""
    v = movement(f["mel"])
    if a is None or v is None or v.treble < 0.025 or v.similarity > 0.96:
        return None
    changing = v.similarity < 0.925 and (v.dim10 < 2.95 or v.concentrated < 0.2)
    quiet = a["spread"] > 0.48 and entropy(a) > 3.5
    if not (changing or quiet):
        return None
    level = np.quantile(abs(x), 0.999)
    if level < 1.0:
        return None
    adjusted = bg.analyse(x / level * 16000.0)
    if adjusted is None:
        return None
    h = bg.measurements(bg.weight(adjusted, len(x), "fixed"), bg.SR)
    if (
        np.ptp(np.quantile(h["db"], [0.1, 0.9])) < 6
        or np.quantile(h["period"][:, 0], 0.9) < 0.48
        or reject(movement(h["mel"])) is not None
    ):
        return None
    return h


def process(f, x):
    """Propose a single route for every candidate reader, preserving raw input."""
    from loop4 import low

    a = bg.analyse(x)
    if low(f):
        h = retry(f, x, a)
        return (None, "low", "raw") if h is None else (h, "retry", "fixed")
    reason = reject(movement(f["mel"]))
    if reason:
        return None, reason, "raw"
    chosen = mode(a)
    if chosen != "raw":
        h = bg.measurements(bg.weight(a, len(x), chosen), bg.SR)
        if not low(h):
            return h, "pass", chosen
    return f, "pass", "raw"
