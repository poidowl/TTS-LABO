"""Retry a sparse recording only when R17 stopped at its low range guard."""

from dataclasses import dataclass

import background7 as bg
import bed13
import listen17
import numpy as np
import voice16
from scipy.ndimage import uniform_filter1d as smooth

HOP = 160
MIN_ANCHORS = 3


@dataclass(frozen=True)
class Check:
    start: int
    stop: int
    early: int
    late: int

    @property
    def supported(self):
        return min(self.early, self.late) >= MIN_ANCHORS


def span(samples):
    """10 ms hop units. Retain the whole event, including intervening gaps."""
    x = np.asarray(samples, dtype=float)
    if x.ndim != 1 or not np.isfinite(x).all() or len(x) > 30 * bg.SR:
        raise ValueError("expected at most 30 s of finite mono PCM")
    n = len(x) // HOP
    if n < 100:
        return None
    rms = np.sqrt(np.mean(x[: n * HOP].reshape(n, HOP) ** 2, axis=1))
    peak = rms.max()
    if peak < 15:
        return None
    on = np.flatnonzero(rms >= peak / 80)
    if on[-1] - on[0] + 1 > 0.4 * n:
        return None
    return max(0, int(on[0]) - 12), min(n, int(on[-1]) + 13)


def evidence(p):
    """R16's whitened lag per frame. Count two distinct recurring spectra."""
    energy = p.sum(1)
    active = energy > energy.max() * 0.001
    scale = smooth(p, 37, axis=1).clip(0.0) + 0.0003 * energy[:, None] + 1.0e-14
    flat = p / scale
    flat[:, :6] = 0
    ac = np.fft.irfft(flat, n=1024, axis=1)[:, 28:220] * 512
    ac /= np.maximum(flat.sum(1), 80)[:, None]
    ac *= 1.0 + 0.92 * (np.arange(28, 220) / 213) ** 1.8
    lag = smooth(ac.max(1) * active, 3)
    top = np.add.reduceat(p, voice16.EDGES[:-1], axis=1).max(1)
    keep = np.flatnonzero(active & (lag >= 0.60) & (top <= 0.75 * energy))
    if len(keep) < 2:
        return 0, 0
    # Square-root power vectors have unit norm. Separate by >= one 40 ms window.
    shape = np.sqrt(p[keep] / energy[keep, None])
    pairs = (keep[None, :] - keep[:, None] >= 4) & (shape @ shape.T <= np.sqrt(0.5))
    return int(pairs.any(1).sum()), int(pairs.any(0).sum())


def inspect(samples):
    bounds = span(samples)
    if bounds is None:
        return None
    start, stop = bounds
    signal = np.asarray(samples[start * HOP : stop * HOP], dtype=float)
    return Check(start, stop, *evidence(voice16.power_spectrum(signal / 32768.0)))


def retry(reader, base, samples, check, *, unguarded=False):
    """Keep all earlier vetoes and successful outputs. Return original time coordinates."""
    if (
        base.guard != "low"
        or base.segments
        or check is None
        or not (unguarded or check.supported)
    ):
        return base
    if not 0 <= check.start < check.stop <= len(samples) // HOP:
        raise ValueError("outside recording")
    x = np.asarray(samples[check.start * HOP : check.stop * HOP], dtype=float)
    f = bg.measurements(x / 32768.0, bg.SR)
    h, _, mode, bed = bed13.route(f, x)
    if h is None:
        return base
    z, mode = bed13.revise(h, mode, bed, len(x), "R13")
    seq = listen17.evaluate(reader, z, ("R12",), True, mode)["R12"]
    if not any(s != "_" for s, _, _ in seq):
        return base
    seg = [(s, int(a) + check.start, int(b) + check.start) for s, a, b in seq]
    return listen17.Result(seg, "sparse_retry", mode, z is not h)


def decode(reader, path, *, control=False):
    """Control also checks the local window without requiring paired evidence."""
    batch, obs, carrier = listen17.decode(reader, path, ("R17",))
    base = batch["R17"]
    results = {"R17": base, "R18": base}
    if control:
        results["local"] = base
    check = None
    if base.guard == "low" and not base.segments:
        _, x = bg.read_input(path)
        check = inspect(x)
        if check and (control or check.supported):
            candidate = retry(reader, base, x, check, unguarded=control)
            if control:
                results["local"] = candidate
            if check.supported:
                results["R18"] = candidate
    return results, obs, carrier, check
