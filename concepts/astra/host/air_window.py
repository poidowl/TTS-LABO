"""Experimental 4+4 timing inside unvoiced KOE1 rows. No new file format.

The caller supplies aligned, untrimmed float audio at 24 kHz in full-scale
units. Pass the noise stem to redistribute(), before mixing and final gain.
"""
from pathlib import Path
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
try:
    from edge24 import split
finally:
    sys.path.pop(0)


def _check(wave, rows):
    x = np.asarray(wave, dtype=float)
    if x.ndim != 1 or not len(x) or not np.isfinite(x).all():
        raise ValueError("expected nonempty finite mono samples")
    if rows.dtype != np.uint8 or rows.shape != ((len(x) + 239) // 240, 52):
        raise ValueError("expected one 52-byte KOE1 row per 240 samples")
    return x


def _power(x):
    return np.sum(x*x, axis=-1)


def _bands(x, n):
    return np.stack(split(x))[:, :n*240].reshape(2, n, 2, 120)


def mark(source, rows):
    """Return an in-memory copy. Keep byte 2 and all pitched rows intact."""
    x = _check(source, rows)
    n = len(x) // 240
    result = rows.copy()
    unvoiced = ~rows[:n, :2].any(axis=1)
    if rows[:n, 4][unvoiced].any():
        raise ValueError("byte 4 is already in use on an unvoiced row")
    if n:
        power = _power(_bands(x, n)) + 1.2e-10
        first = np.rint(15 * power[:, :, 0] / power.sum(axis=-1)).astype(np.uint8)
        result[:n, 4][unvoiced] = ((first[0] << 4) | first[1])[unvoiced]
    return result


def _balance(bands, fractions):
    """Return the closest feasible front/back energy split in each band.

    Inside each 5 ms half, gain is 1 + w*(g-1). The first and last
    samples stay fixed. Solve A*g^2 + B*g + C for the interior gain,
    bounded to [0, 2]. The two halves share one fixed energy budget.
    """
    i = np.arange(120)
    w = np.sin(np.minimum(np.minimum(i, 119-i) / 12., 1.) * np.pi/2) ** 2
    moved, fixed = bands*w, bands*(1-w)
    a = _power(moved)
    b = 2 * (moved * fixed).sum(axis=-1)
    c = _power(fixed)
    total = _power(bands).sum(axis=-1)
    peak = 4*a + 2*b + c
    lo = np.maximum(c[..., 0], total - peak[..., 1])
    hi = np.minimum(peak[..., 0], total - c[..., 1])
    first = np.clip(fractions * total, lo, hi)
    z = np.maximum(0, np.stack([first, total - first], axis=-1) - c)
    denominator = b + np.sqrt(b*b + 4*a*z)
    gain = np.divide(2*z, denominator, out=np.zeros_like(z), where=denominator > 0)
    return fixed + np.clip(gain, 0., 2.)[..., None] * moved


def redistribute(air, marked, *, reverse=False, strength=1.):
    """Read the experimental rows. Return new noise and a mask of eligible rows."""
    if not 0. <= strength <= 1.:
        raise ValueError("expected a strength between zero and one")
    x = _check(air, marked)
    n = len(x) // 240
    use = np.zeros(len(marked), dtype=bool)
    out = x.copy()
    if n < 5:
        return out, use
    unvoiced = ~marked[:n, :2].any(axis=1)
    # Leave two full rows on each side of a pitch boundary or file end.
    interior = np.convolve(unvoiced.astype(int), np.ones(5, int), mode='same') == 5
    bands = _bands(x, n)
    # Both bands of the original carrier must exceed -60 dBFS in this row.
    active = (_power(bands).sum(axis=-1) / 240 > 1e-6).all(axis=0)
    use[:n] = interior & active
    idx = np.flatnonzero(use)
    code = marked[idx, 4]
    fractions = np.stack([code >> 4, code & 15]) / 15.
    if reverse:
        fractions = 1 - fractions
    if strength == 0.:
        return out, use
    if strength < 1.:
        # Interpolate energy shares, then solve for the gain. Interpolating
        # waveforms directly can lower the two-band energy budget.
        p = _power(bands[:, idx])
        current = p[..., 0] / p.sum(axis=-1)
        fractions = current + strength * (fractions - current)
    changed = _balance(bands[:, idx], fractions).sum(axis=0)
    cells = out[:n*240].reshape(n, 2, 120)
    # Preserve even the last bit of both endpoint samples.
    cells[idx, :, 1:-1] = changed[:, :, 1:-1]
    return out, use
