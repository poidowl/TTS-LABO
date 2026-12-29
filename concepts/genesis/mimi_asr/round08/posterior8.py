"""Weighted support for each phone at each frame, summed over full paths.

A Gibbs distribution over decoder costs, not calibrated correctness probabilities.
The result includes silence. No candidate list, random draws or beam pruning.
"""

import ctypes
import subprocess
import tempfile
from functools import lru_cache
from pathlib import Path

import numpy as np


@lru_cache(maxsize=1)
def _function():
    cpp = Path(__file__).resolve().with_suffix(".cpp")
    with tempfile.TemporaryDirectory() as root:
        out = str(Path(root) / "posterior.so")
        subprocess.run(
            [
                "c++",
                "-std=c++17",
                "-O3",
                "-Wall",
                "-Wextra",
                "-fPIC",
                "-shared",
                str(cpp),
                "-o",
                out,
            ],
            check=True,
        )
        fn = ctypes.CDLL(out).forward_backward
    arr = np.ctypeslib.ndpointer(dtype=np.float64, flags="C_CONTIGUOUS")
    fn.argtypes = [ctypes.c_int] * 4 + [ctypes.c_double] + [arr] * 7
    fn.restype = ctypes.c_double
    return fn


def posterior(cost, durations, transition, adjustment, pause, temp=1.5):
    """Return log total path mass and frame, start and end phone marginals."""
    cost, durations, transition, adjustment = [
        np.ascontiguousarray(a, dtype="d")
        for a in (cost, durations, transition, adjustment)
    ]
    n, m, _ = cost.shape
    if (
        not 1 <= n <= 3000
        or not 1 <= m <= 64
        or not 1 <= len(durations) <= 90
        or not isinstance(pause, (int, np.integer))
        or not 0 <= pause < m
        or not np.isfinite(temp)
        or temp <= 0
        or cost.shape != (n, m, 3)
        or durations.shape != (len(durations), m)
        or transition.shape != (m, m, m)
        or adjustment.shape != (n + 1, m, m)
        or not np.isfinite(cost).all()
        or not np.isfinite(adjustment).all()
        or not np.isfinite(transition).all()
        or not np.isfinite(durations[0, pause])
        or np.isnan(durations).any()
        or np.isneginf(durations).any()
    ):
        raise ValueError("invalid semi-Markov inputs")
    p = np.zeros((n, m))
    start = np.zeros((n + 1, m))
    end = np.zeros_like(start)
    z = _function()(
        n,
        m,
        len(durations),
        pause,
        temp,
        cost,
        durations,
        transition,
        adjustment,
        p,
        start,
        end,
    )
    if (
        not np.isfinite(z)
        or not all(np.isfinite(a).all() and a.min() >= -1e-7 for a in (p, start, end))
        or np.max(abs(p.sum(1) - 1)) > 1e-7
        or abs(start[0].sum() - 1) > 1e-7
        or abs(end[-1].sum() - 1) > 1e-7
    ):
        raise ArithmeticError("unstable posterior normalization")
    return z, p.clip(0, 1), start, end


def adjusted(cost, durations, transition, adjustment, pause):
    """Return a new frame cost. Keep all phase, duration and boundary contrasts."""
    _, p, _, _ = posterior(cost, durations, transition, adjustment, pause)
    p = p.astype("f")
    return cost - (0.3 * p + 0.1 * np.log(p.clip(1.0e-4)))[:, :, None]
