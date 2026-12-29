"""Training only. Marginalize duration, gap and boundary uncertainty in log space."""

import ctypes
import subprocess
import tempfile
from functools import lru_cache
from pathlib import Path

import numpy as np


@lru_cache(maxsize=1)
def _library():
    src = Path(__file__).resolve().with_suffix(".cpp")
    with tempfile.TemporaryDirectory() as tmp:
        out = str(Path(tmp) / "align.so")
        subprocess.run(
            ["c++", "-std=c++17", "-O3", "-fPIC", "-shared", str(src), "-o", out],
            check=True,
        )
        fn = ctypes.CDLL(out).forced
    real = np.ctypeslib.ndpointer(dtype="d", flags="C_CONTIGUOUS")
    fn.argtypes = (
        [ctypes.c_int] * 5
        + [ctypes.c_double, np.ctypeslib.ndpointer(dtype="i", flags="C_CONTIGUOUS")]
        + [real] * 7
    )
    fn.restype = ctypes.c_double
    return fn


def marginal(reference, pause, scores, duration, onset, offset, gap_cost=3.0):
    """Natural log path sum, frame-by-phone-by-phase mass, starts, ends.

    Each reference phone occupies 1..limit frames weighted by duration[d-1].
    The two boundary log scores are at the first and past-the-last frame.
    An optional internal pause pays gap_cost exactly once. Leading and trailing
    pauses have no opening penalty. Silence occupies phase zero only. Boundary
    counts exclude pauses, so their sums equal the reference length.
    """
    ref = np.asarray(reference)
    if ref.ndim != 1 or (ref.size and ref.dtype.kind not in "iu"):
        raise ValueError("expected integer phone indices")
    s, d, a, b = [
        np.ascontiguousarray(z, dtype="d") for z in (scores, duration, onset, offset)
    ]
    if s.ndim != 2 or d.ndim != 2:
        raise ValueError("expected 2D time and duration scores")
    n, m = s.shape
    if (
        not 1 <= n <= 3000
        or not 1 <= m <= 64
        or not 1 <= len(d) <= 120
        or len(ref) > min(n, 512)
        or not isinstance(pause, (int, np.integer))
        or not 0 <= pause < m
        or (ref == pause).any()
        or (ref < 0).any()
        or (ref >= m).any()
        or d.shape != (len(d), m)
        or a.shape != (n + 1, m)
        or b.shape != a.shape
        or not np.isfinite(gap_cost)
        or gap_cost < 0
        or any(not np.isfinite(x).all() for x in (s, a, b))
        or np.isnan(d).any()
        or np.isposinf(d).any()
    ):
        raise ValueError("invalid alignment inputs")
    mass = np.zeros((n + 1, m, 3))
    left = np.zeros_like(a)
    right = np.zeros_like(b)
    z = _library()(
        n,
        m,
        len(d),
        pause,
        len(ref),
        gap_cost,
        np.ascontiguousarray(ref, dtype="i"),
        s,
        d,
        a,
        b,
        mass,
        left,
        right,
    )
    if not np.isfinite(z):
        raise ArithmeticError("no complete finite transcript path")
    occ = mass[:-1]
    counts = np.bincount(ref.astype(int), minlength=m)
    if (
        any(
            not np.isfinite(x).all() or x.min() < -1e-7 or x.max() > 1 + 1e-7
            for x in (occ, left, right)
        )
        or np.abs(occ.sum((1, 2)) - 1).max() > 1e-7
        or any(np.abs(x.sum(0) - counts).max() > 1e-7 for x in (left, right))
        or np.abs(
            np.cumsum(left - right, axis=0)[:-1].sum(1) + occ[:, pause, 0] - 1
        ).max()
        > 1e-7
    ):
        raise ArithmeticError("unstable alignment masses")
    return z, occ.clip(0.0, 1.0), left.clip(0.0, 1.0), right.clip(0.0, 1.0)
