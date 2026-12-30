"""Check for speech structure before recognition. No candidate, reference,
estimated fundamental frequency or recorded background enters the decision.
"""

from dataclasses import dataclass

import numpy as np
from scipy.ndimage import uniform_filter1d as smooth

SR = 16000
MIN_SAMPLES = SR
EDGES = np.rint(np.geomspace(6, 320, 17)).astype(int)


@dataclass(frozen=True)
class Evidence:
    level_db: float
    lag: float
    change: float
    attack: float
    ratio: float

    @property
    def support(self):
        return self.lag + self.change - 1.5 * self.attack + 0.30 * self.ratio


def power_spectrum(x):
    # 40 ms Hann window every 10 ms. Centers match the middle of each hop.
    z = np.pad(x, (320, 320), mode="edge")
    frames = np.lib.stride_tricks.sliding_window_view(z, 640)[80::160]
    local = (frames - frames.mean(1, keepdims=True)) * np.hanning(640)
    return abs(np.fft.rfft(local, n=1024, axis=1)[:, :320]) ** 2


def periodic_support(p, active):
    # Downweight channels standing alone and remove the DC neighborhood.
    local = smooth(p, 37, axis=1).clip(0.0) + 0.0003 * p.sum(1)[:, None] + 1.0e-14
    flat = p / local
    flat[:, :6] = 0.0
    ac = np.fft.irfft(flat, n=1024, axis=1)[:, 28:220] * 512
    ac /= np.maximum(flat.sum(1), 80)[:, None]
    # Approximate compensation for Hann overlap loss at longer shifts.
    # This is a score, not a probability. It can exceed one.
    ac *= 1.0 + 0.92 * (np.arange(28, 220) / 213) ** 1.8
    return float(np.quantile(smooth(ac.max(1) * active, 3), 0.98))


def movement(p, active):
    # One number per band relative to the frame mean, differences 60/10 ms.
    bands = np.add.reduceat(p, EDGES[:-1], axis=1)
    db = 10 * np.log10((bands / bands.mean().clip(1.0e-15)).clip(1.0e-5))

    def dispersion(k):
        use = active[k:] | active[:-k]
        if not use.any():
            return 0.0
        diff = (db[k:] - db[:-k])[use]
        return float(np.std(diff - diff.mean(1, keepdims=True)))

    return dispersion(6) / max(dispersion(1), 1.0e-9)


def measure(samples):
    """R7 resampled mono in PCM16 units. No intervention under one second."""
    x = np.asarray(samples, dtype=float)
    if x.ndim != 1 or not x.size or not np.isfinite(x).all() or x.size > SR * 30:
        raise ValueError("invalid recording")
    if len(x) < MIN_SAMPLES:
        return None
    x = x / 32768.0
    level = float(20 * np.log10(np.quantile(abs(x), 0.99).clip(1.0e-12)))
    p = power_spectrum(x)
    energy = p.sum(1)
    active = energy > energy.max() * 0.001
    share = np.sqrt(p / energy.clip(1.0e-16)[:, None])
    use = active[6:] & active[:-6]
    change = (
        float(1.0 - (share[6:] * share[:-6]).sum(1)[use].mean()) if use.any() else 0.0
    )
    rms = np.sqrt(energy / energy.max().clip(1.0e-10))
    attack = float(np.abs(np.diff(rms)).sum() / max(0.01, rms.sum()))
    return Evidence(
        level, periodic_support(p, active), change, attack, movement(p, active)
    )


def abstain(e, mode="R16"):
    if mode not in ("R13", "lag", "joint", "R16"):
        raise ValueError("invalid decision")
    if e is None or mode == "R13":
        return False
    if mode == "lag":
        return e.lag < 0.50
    if mode == "R16" and e.level_db <= -48.0:
        return False
    return e.lag < 0.60 and (e.support < 0.90 or e.ratio < 1.70)
