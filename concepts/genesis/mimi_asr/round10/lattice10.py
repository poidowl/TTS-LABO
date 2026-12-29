"""Phone-only rescoring, with the acoustic costs and margins of the first path.

A zero cutoff and no beam enumerate the full model for small independent tests.
Use a beam for large context inventories. No reading or transcript is supplied.
"""

import ctypes
import subprocess
import tempfile
from functools import lru_cache
from pathlib import Path

import numpy as np


@lru_cache(maxsize=1)
def _function():
    src = Path(__file__).resolve().with_suffix(".cpp")
    with tempfile.TemporaryDirectory() as tmp:
        out = str(Path(tmp) / "lattice.so")
        subprocess.run(
            [
                "c++",
                "-std=c++17",
                "-O3",
                "-Wall",
                "-Wextra",
                "-fPIC",
                "-shared",
                str(src),
                "-o",
                out,
            ],
            check=True,
        )
        fn = ctypes.CDLL(out).visit
    real = np.ctypeslib.ndpointer(dtype="d", flags="C_CONTIGUOUS")
    index = np.ctypeslib.ndpointer(dtype="i", flags="C_CONTIGUOUS")
    fn.argtypes = (
        [ctypes.c_int] * 6
        + [ctypes.c_double] * 2
        + [real, real, real, index, index, real, real, real, real, index, index, real]
    )
    fn.restype = ctypes.c_int
    return fn


def check(graph, labels):
    m = len(labels)
    p = labels.index("_")
    k = len(graph.last)
    if (
        not 2 <= m <= 40
        or len(set(labels)) != m
        or not 1 <= k <= 300000
        or graph.last.shape != (k,)
        or graph.advance.shape != (k, m)
        or graph.cost.shape != (k, m)
        or any(
            x.dtype != np.dtype(t) or not x.flags.c_contiguous
            for x, t in [(graph.last, "i"), (graph.advance, "i"), (graph.cost, "d")]
        )
        or graph.last[0] != p
        or (graph.advance[:, p] != 0).any()
        or graph.advance.min() < 0
        or graph.advance.max() >= k
        or not np.isfinite(graph.cost).all()
        or not (graph.last[graph.advance] == np.arange(m)).all()
    ):
        raise ValueError("invalid phone graph")
    # Guard even unreachable states, as native code uses 'last' as an index.
    if graph.last.min() < 0 or graph.last.max() >= m:
        raise ValueError("invalid phone ID")


def retained(trace, labels, n, durations):
    k = len(labels)
    keep = np.zeros((n, k), "i")
    stop = 0
    for s, a, b in trace:
        y = labels.index(s)
        if not (
            isinstance(a, (int, np.integer))
            and isinstance(b, (int, np.integer))
            and stop == a < b <= n
            and b - a <= len(durations)
            and np.isfinite(durations[b - a - 1, y])
        ):
            raise ValueError("invalid first-pass interval")
        keep[a, y] = b
        stop = b
    if trace and stop != n:
        raise ValueError("incomplete first-pass trace")
    return keep


class Search:
    def __init__(self, graph, labels):
        check(graph, labels)
        self.labels = tuple(labels)
        self.pause = labels.index("_")
        for a in (graph.cost, graph.last, graph.advance):
            a.setflags(write=False)
        self.graph = graph

    def decode(
        self, cost, duration, edge, margins, trace, charge, *, beam=48, cutoff=0.0004
    ):
        fr, dur, adj, p, left, right = [
            np.ascontiguousarray(a, dtype="d") for a in (cost, duration, edge, *margins)
        ]
        n = len(fr)
        m = len(self.labels)
        k = len(self.graph.last)
        if (
            not 1 <= n <= 3000
            or not 1 <= len(dur) <= 90
            or fr.shape != (n, m, 3)
            or dur.shape != (len(dur), m)
            or adj.shape != (n + 1, m, m)
            or p.shape != (n, m)
            or left.shape != (n + 1, m)
            or right.shape != left.shape
            or not isinstance(beam, (int, np.integer))
            or not 0 <= beam <= 4096
            or (not beam and k * n > 2000000)
            or not (0 <= cutoff <= 1)
            or not np.isfinite(charge)
            or np.isnan(dur).any()
            or np.isneginf(dur).any()
            or not all(np.isfinite(a).all() for a in (fr, adj, p, left, right))
            or any(a.min() < -1e-6 or a.max() > 1 + 1e-6 for a in (p, left, right))
        ):
            raise ValueError("invalid lattice or pruning parameters")
        keep = retained(trace, self.labels, n, dur)
        report = np.zeros(4)
        out = np.empty(n, "i")
        length = _function()(
            n,
            m,
            len(dur),
            k,
            self.pause,
            beam,
            cutoff,
            charge,
            fr,
            dur,
            self.graph.cost,
            self.graph.advance,
            self.graph.last,
            adj,
            p,
            left,
            right,
            keep,
            out,
            report,
        )
        if length == -2:
            raise RuntimeError("C++ search failed")
        if length <= 0 or length > n:
            raise ArithmeticError("no finite phone path")
        result = []
        a = 0
        for value in out[:length][::-1]:
            b, s = divmod(int(value), m)
            result.append((self.labels[s], a, b))
            a = b
        return result, report
