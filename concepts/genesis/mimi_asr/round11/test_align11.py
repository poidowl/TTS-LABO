"""Compare every boundary and phase to explicit small-path enumeration."""

import unittest

import numpy as np
from align11 import marginal
from scipy.special import logsumexp


def brute(ref, pause, x, dur, left, right, opening):
    n, m = x.shape
    rows = []

    def visit(i, t, path, score):
        if i == len(ref):
            rows.append((score + x[t:, pause].sum(), path))
            return
        y = ref[i]
        for a in range(t, n):
            g = x[t:a, pause].sum() - (opening if a > t and i > 0 else 0.0)
            for b in range(a + 1, min(n, a + len(dur)) + 1):
                val = (
                    score
                    + g
                    + left[a, y]
                    + right[b, y]
                    + x[a:b, y].sum()
                    + dur[b - a - 1, y]
                )
                visit(i + 1, b, path + [(a, b, y)], val)

    visit(0, 0, [], 0.0)
    total = logsumexp([r[0] for r in rows])
    mass = np.zeros((n, m, 3))
    starts = np.zeros_like(left)
    ends = np.zeros_like(right)
    for value, path in rows:
        weight = np.exp(value - total)
        which = np.full(n, pause)
        phase = np.zeros(n, int)
        for a, b, y in path:
            starts[a, y] += weight
            ends[b, y] += weight
            which[a:b] = y
            for k, frames in enumerate(np.array_split(np.arange(a, b), 3)):
                phase[frames] = k
        mass[np.arange(n), which, phase] += weight
    return total, mass, starts, ends


class AlignmentTests(unittest.TestCase):
    def test_paths(self):
        rng = np.random.default_rng(230911)
        for n, ref, pause in [
            (1, [], 2),
            (5, [], 0),
            (4, [0], 1),
            (6, [1, 1], 0),
            (7, [2, 1, 2], 0),
            (8, [0, 1], 2),
        ]:
            for opening in (0.0, 2.5):
                with self.subTest(n=n, ref=ref, gap=opening):
                    x = rng.normal(size=(n, 3))
                    d = rng.normal(size=(5, 3))
                    if n >= 6:
                        d[0, :] = -np.inf
                    a, b = rng.normal(size=(2, n + 1, 3))
                    args = (ref, pause, x, d, a, b, opening)
                    real = marginal(*args)
                    expected = brute(*args)
                    for l, r in zip(real, expected, strict=True):
                        np.testing.assert_allclose(l, r, rtol=1e-10, atol=1e-10)

    def test_large_constant(self):
        # Adding the same value to every phone in a frame preserves all posterior masses.
        rng = np.random.default_rng(226)
        s = rng.normal(size=(300, 4))
        d = rng.normal(size=(31, 4))
        a, b = rng.normal(size=(2, 301, 4))
        ref = [1, 2, 3, 3, 2] * 8
        old = marginal(ref, 0, s, d, a, b)
        alt = marginal(ref, 0, s - 73.0, d, a, b)
        self.assertAlmostEqual(alt[0] + 73 * len(s), old[0], places=8)
        for x, y in zip(old[1:], alt[1:], strict=True):
            np.testing.assert_allclose(x, y, atol=1e-8)

    def test_reject(self):
        x = np.zeros((5, 2))
        a = np.zeros((6, 2))
        for ref in ([0], [2], [-1], [1.0], [2**40 + 1], [1] * 6):
            with self.subTest(ref=ref), self.assertRaises(ValueError):
                marginal(ref, 0, x, x, a, a)
        with self.assertRaises(ArithmeticError):
            marginal([1, 1], 0, x, np.full_like(x, -np.inf), a, a)
        with self.assertRaises(ValueError):
            marginal([1], 0, x, x, a[:-1], a)


if __name__ == "__main__":
    unittest.main()
