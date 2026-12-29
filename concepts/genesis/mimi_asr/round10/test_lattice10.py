"""Independent full enumeration of all labels and durations on short signals."""

import unittest
from dataclasses import replace

import numpy as np
from context10 import build, fit
from lattice10 import Search
from test_context10 import rows


def enumerate_all(labels, graph, frame, dur, edge, charge):
    n, m, _ = frame.shape
    p = labels.index("_")

    def walk(t, state, trace, value):
        prev = graph.last[state]
        if t == n:
            yield value + graph.cost[state, p] + edge[t, prev, p], trace
            return
        for s in range(m):
            for j in range(min(len(dur), n - t)):
                if not np.isfinite(dur[j, s]):
                    continue
                v = value + graph.cost[state, s] + dur[j, s] + charge * (s != p)
                if t:
                    v += edge[t, prev, s]
                a, b = divmod(j + 1, 3)
                bands = [0] * (a + (b > 0)) + [1] * (a + (b > 1)) + [2] * a
                v += sum(frame[t + i, s, h] for i, h in enumerate(bands))
                yield from walk(
                    t + j + 1,
                    graph.advance[state, s],
                    trace + [(labels[s], t, t + j + 1)],
                    v,
                )

    return min(walk(0, 0, [], 0))


class TestSearch(unittest.TestCase):
    def setUp(self):
        self.labels = ["o", "_", "k"]
        self.rng = np.random.default_rng(104)
        p = self.rng.random((3, 3, 3)) + 0.1
        p[:, 1] = p[1, 1]
        self.graph = build(
            -np.log(p / p.sum(2, keepdims=True)),
            fit(rows("okokok", "kokoko", "okokok", "oooo"), self.labels, 4, 1),
        )
        self.reader = Search(self.graph, self.labels)

    def inputs(self, n):
        fr = self.rng.normal(size=(n, 3, 3))
        dur = self.rng.normal(size=(4, 3))
        dur[:2, 2] = np.inf
        a = self.rng.normal(size=(n + 1, 3, 3))
        return (
            fr,
            dur,
            a,
            (np.zeros((n, 3)), np.zeros((n + 1, 3)), np.zeros((n + 1, 3))),
        )

    def test_brute_force(self):
        for n in range(1, 8):
            fr, dur, edge, mass = self.inputs(n)
            q = -0.2 if n % 2 else 0.5
            val, best = enumerate_all(self.labels, self.graph, fr, dur, edge, q)
            arr, report = self.reader.decode(
                fr, dur, edge, mass, [], q, beam=0, cutoff=0.0
            )
            self.assertAlmostEqual(report[0], val, places=10)
            self.assertEqual(arr, best)
            # Retained segments survive even when all marginal evidence is absent.
            result, only = self.reader.decode(
                fr, dur, edge, mass, arr, q, beam=1, cutoff=1.0
            )
            self.assertEqual(result, best)
            self.assertEqual(len(best), only[1])

    def test_beam_and_ring(self):
        fr, dur, edge, mass = self.inputs(101)
        x, s = self.reader.decode(fr, dur, edge, mass, [], 0.3, beam=1, cutoff=0)
        _, t = self.reader.decode(fr, dur, edge, mass, [], 0.3, beam=0, cutoff=0)
        self.assertGreaterEqual(s[0] + 1.0e-8, t[0])
        self.assertGreater(s[3], 0)
        self.assertEqual(x[-1][2], 101)
        self.assertEqual([0] + [a[2] for a in x[:-1]], [a[1] for a in x])
        with self.assertRaises(ArithmeticError):
            self.reader.decode(fr, dur, edge, mass, [], 0.3, cutoff=1.0)

    def test_validation(self):
        for k in (-1, 999):
            nxt = self.graph.advance.copy()
            nxt[0, 0] = k
            with self.assertRaises(ValueError):
                Search(replace(self.graph, advance=nxt), self.labels)
        fr, dur, edge, mass = self.inputs(3)
        for t in [
            [("o", 0, 1)],
            [("k", 0, 1), ("o", 1, 3)],
            [("o", 0, 3), ("o", 3, 4)],
        ]:
            with self.assertRaises(ValueError):
                self.reader.decode(fr, dur, edge, mass, t, 0.2)
        for change in [{"beam": -1}, {"beam": 0.5}, {"cutoff": np.nan}]:
            with self.assertRaises(ValueError):
                self.reader.decode(fr, dur, edge, mass, [], 0.3, **change)
        edge[0, 0, 0] = np.nan
        with self.assertRaises(ValueError):
            self.reader.decode(fr, dur, edge, mass, [], 0.1)


if __name__ == "__main__":
    unittest.main()
