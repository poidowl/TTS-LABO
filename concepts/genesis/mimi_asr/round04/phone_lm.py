"""Train a smoothed phone trigram, and decode with the three-phase duration model."""

import ctypes
from functools import lru_cache
from pathlib import Path
import subprocess
import tempfile

import numpy as np


def learn(seg, labels):
    """Interpolate trigram counts with the training bigram by Witten-Bell smoothing."""
    index = {s: i for i, s in enumerate(labels)}
    m = len(labels)
    pairs = np.full((m, m), 0.025)
    triples = np.zeros((m, m, m))
    for row in seg:
        ids = [index[s] for s, lo, hi in row]
        for x, y in zip(ids, ids[1:]):
            pairs[x, y] += 1
        for x, y, z in zip(ids, ids[1:], ids[2:]):
            triples[x, y, z] += 1
    pairs /= pairs.sum(axis=1, keepdims=True)
    types = np.maximum(1, np.count_nonzero(triples, axis=2, keepdims=True))
    counts = triples + types * pairs
    # Reset after silence so splitting a long pause never changes its context.
    counts[:, index["_"], :] = pairs[index["_"]]
    return -np.log(counts / counts.sum(axis=2, keepdims=True))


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
    func.argtypes = [ctypes.c_int] * 4 + [real, real, real, output]
    func.restype = ctypes.c_int
    return func


def decode3(model, costs, lm, weight):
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
    size = _decoder()(n, m, len(dur), pause, costs, dur, trans, result)
    if size < 0:
        raise ValueError("No finite path")
    return [model.labels[i] for i in result[:size][::-1]]
