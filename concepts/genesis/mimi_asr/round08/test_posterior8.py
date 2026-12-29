"""Independent exhaustive enumeration of all short segmentations and labelings."""

import unittest

import numpy as np
from posterior8 import adjusted, posterior
from scipy.special import logsumexp


def enumerate_paths(cost, dur, tr, edge, p, temp):
    n, m, _ = cost.shape
    scores, paths = [], []

    def walk(start, prev, left, steps, score):
        if start == n:
            scores.append(-(score + tr[prev, left, p] + edge[n, left, p]) / temp)
            paths.append(steps)
            return
        for length in range(1, min(len(dur), n - start) + 1):
            div, extra = divmod(length, 3)
            phases = [0] * (div + (extra > 0)) + [1] * (div + (extra > 1)) + [2] * div
            for phone in range(m):
                if not np.isfinite(dur[length - 1, phone]):
                    continue
                v = score + tr[prev, left, phone] + dur[length - 1, phone]
                if start:
                    v += edge[start, left, phone]
                for i, phase in enumerate(phases):
                    v += cost[start + i, phone, phase]
                walk(
                    start + length,
                    left,
                    phone,
                    [*steps, (start, start + length, phone)],
                    v,
                )

    walk(0, p, p, [], 0.0)
    z = logsumexp(scores)
    occ = np.zeros((n, m))
    starts = np.zeros((n + 1, m))
    ends = np.zeros_like(starts)
    for w, steps in zip(np.exp(scores - z), paths, strict=True):
        for a, b, y in steps:
            occ[a:b, y] += w
            starts[a, y] += w
            ends[b, y] += w
    return z, occ, starts, ends


class TestPosterior(unittest.TestCase):
    def test_full_paths(self):
        rng = np.random.default_rng(1921)
        for n, m, p, t in [
            (1, 2, 0, 1.0),
            (4, 3, 2, 0.65),
            (6, 3, 1, 1.5),
            (7, 2, 0, 2.3),
        ]:
            cost = rng.normal(size=(n, m, 3))
            dur = rng.normal(size=(4, m))
            dur[:2, (p + 1) % m] = np.inf
            tr = rng.normal(size=(m, m, m))
            edge = rng.normal(size=(n + 1, m, m))
            args = (cost, dur, tr, edge, p, t)
            for x, y in zip(posterior(*args), enumerate_paths(*args), strict=True):
                np.testing.assert_allclose(x, y, atol=2e-12, rtol=2e-12)
            out = adjusted(*args[:-1])
            np.testing.assert_allclose(
                out[:, :, 0] - out[:, :, 1], cost[:, :, 0] - cost[:, :, 1]
            )

    def test_duration_and_silence(self):
        a = np.zeros((7, 2, 3))
        d = np.full((3, 2), np.inf)
        d[0, 1] = 0.0
        z, p, start, end = posterior(a, d, np.zeros((2, 2, 2)), np.zeros((8, 2, 2)), 1)
        self.assertAlmostEqual(z, 0.0)
        np.testing.assert_equal(p[:, 1], 1.0)
        np.testing.assert_equal(start[:-1, 1], 1.0)
        np.testing.assert_equal(end[1:, 1], 1.0)

    def test_shift_and_long_record(self):
        rng = np.random.default_rng(9841)
        a = rng.normal(size=(3000, 3, 3))
        d = rng.normal(size=(33, 3))
        tr = rng.normal(size=(3, 3, 3))
        edge = rng.normal(size=(3001, 3, 3))
        args = (d, tr, edge, 2, 1.5)
        z, p, _, _ = posterior(a, *args)
        offsets = rng.uniform(2, 30, (len(a), 1, 1))
        z2, p2, _, _ = posterior(a + offsets, *args)
        self.assertAlmostEqual(z - z2, float(offsets.sum() / 1.5), places=6)
        np.testing.assert_allclose(p, p2, atol=1e-9)
        for bad in (0, np.nan, np.inf):
            with self.assertRaises(ValueError):
                posterior(a, d, tr, edge, 2, bad)
        with self.assertRaises(ValueError):
            posterior(a, d, tr, edge[1:], 2)


if __name__ == "__main__":
    unittest.main()
