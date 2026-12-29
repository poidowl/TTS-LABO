"""R4 decoder with a measured VANE transition score and optional time trace."""

import ctypes
from functools import lru_cache
from pathlib import Path
import subprocess
import tempfile

import numpy as np


@lru_cache(maxsize=1)
def _decoder():
    source = Path(__file__).resolve().with_suffix(".cpp")
    with tempfile.TemporaryDirectory(prefix="phone_lm-") as tmp:
        lib = str(Path(tmp) / "phone_lm.so")
        subprocess.run(
            ["c++", "-std=c++17", "-O3", "-fPIC", "-shared", str(source), "-o", lib],
            check=True,
        )
        func = ctypes.CDLL(lib).viterbi
    real = np.ctypeslib.ndpointer(dtype=np.float64, flags="C_CONTIGUOUS")
    output = np.ctypeslib.ndpointer(dtype=np.int32, flags="C_CONTIGUOUS")
    func.argtypes = [ctypes.c_int] * 4 + [
        real,
        real,
        real,
        real,
        ctypes.c_double,
        output,
    ]
    func.restype = ctypes.c_int
    return func


def decode(model, costs, lm, weight, adj, gain, trace=False):
    """Use a linear blend in log space between the supplied bigram and trigram."""
    m = len(model.labels)
    n = len(costs)
    pause = model.labels.index("_")
    costs = np.ascontiguousarray(costs, dtype=np.float64)
    dur = np.ascontiguousarray(model.durations, dtype=np.float64)
    if (
        costs.shape != (n, m, 3)
        or lm.shape != (m, m, m)
        or model.transitions.shape != (m, m)
        or not len(dur)
        or dur.shape != (len(dur), m)
    ):
        raise ValueError("Incompatible phone model dimensions")
    trans = model.transitions + weight * (lm - model.transitions)
    trans[:, pause, pause] = model.transitions[pause, pause]
    trans = np.ascontiguousarray(trans, dtype=np.float64)
    result = np.empty(n, dtype=np.int32)
    adj = np.ascontiguousarray(adj, dtype=np.float64)
    if (
        adj.shape != (n + 1, m, m)
        or not np.isfinite(adj).all()
        or not np.isfinite(gain)
    ):
        raise ValueError("Invalid boundary costs")
    size = _decoder()(n, m, len(dur), pause, costs, dur, trans, adj, gain, result)
    if size < 0:
        raise ValueError("No finite path")
    raw = [(model.labels[i % m], int(i // m)) for i in result[:size][::-1]]
    if trace:
        return [(a, raw[j - 1][1] if j else 0, end) for j, (a, end) in enumerate(raw)]
    return [a for a, end in raw if a != "_"]
