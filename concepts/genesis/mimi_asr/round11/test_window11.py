"""Temporal, speaker and training isolation; validate explicit VANE ablation."""

import itertools
import unittest
from unittest.mock import patch

import fit11 as train
import numpy as np
import window11 as m


class Window(unittest.TestCase):
    def test_independent_recordings(self):
        x = np.arange(91).reshape(13, 7)
        ends = np.array([0, 5, 6, 13])
        expected = []
        for a, b in itertools.pairwise(ends):
            for i in range(a, b):
                expected.append(
                    np.concatenate([x[min(max(i + t, a), b - 1)] for t in m.OFFSETS])
                )
        idx = np.array([12, 5, 3, 0, 5, 7, 1, 11])
        np.testing.assert_array_equal(m.window(x, ends, idx), np.array(expected)[idx])

    def test_neighbors(self):
        rows = [[("a", 0, 2), ("b", 2, 3)], [("b", 0, 1), ("a", 1, 4)], [("b", 0, 1)]]
        l, r = train.neighbors(rows, ["a", "_", "b"])
        np.testing.assert_array_equal(l, [1, 1, 0, 1, 2, 2, 2, 1])
        np.testing.assert_array_equal(r, [2, 2, 1, 0, 1, 1, 1, 1])
        for bad in [[("a", 1, 2)], [("a", 0, 2), ("b", 1, 3)], [("a", 0, 0)], []]:
            with self.assertRaises(ValueError):
                train.neighbors([bad], ["a", "_", "b"])

    def test_scatter(self):
        rng = np.random.default_rng(848)
        x = rng.normal(size=(98, 13))
        ids = rng.choice([1, 4, 7, 21, 99], len(x))
        z = np.zeros((13, 13))
        for i in np.unique(ids):
            part = x[ids == i]
            u = part.mean(0)
            z += len(part) * np.outer(u, u)
        np.testing.assert_allclose(train.scatter(x, ids), z, atol=1e-10)

    def test_rank(self):
        rng = np.random.default_rng(5)
        for n in [1, 6, 40]:
            f = {
                "mel": rng.uniform(size=(n, 32)),
                "shape": rng.uniform(size=(n, 24)),
                "level": np.zeros(n),
            }
            with patch.object(m, "project", return_value=rng.normal(size=(n, 54))):
                a = m.channels(f, {})
                with patch.object(m, "measure", side_effect=AssertionError):
                    b = m.channels(f, {}, False)
                np.testing.assert_array_equal(np.delete(a, np.s_[63:68], axis=1), b)
                self.assertEqual(a.shape, (n, 84))
                self.assertTrue(np.isfinite(a).all())
                if n < 9:
                    self.assertEqual(np.count_nonzero(a[:, 63:68]), 0)
                else:
                    self.assertGreater(np.count_nonzero(a[:, 63:68]), 0)
                f["mel"] *= 0.0
                f["level"] -= 100
                self.assertTrue(np.isfinite(m.channels(f, {})).all())

    def test_constant_rank(self):
        for height in (1.25, 2.2, 6.1):
            values = (np.full(41, height), np.ones(41, dtype=bool))
            with patch.object(m, "measure", return_value=values):
                out = m.vane_channels(None)
            np.testing.assert_array_equal(out[:, 2:4], 0)
            np.testing.assert_allclose(out[:, 0], height - 2.2)
            np.testing.assert_allclose(out[:, 1], height - 2.2, atol=1e-12)

    def test_table(self):
        rng = np.random.default_rng(887)
        x = rng.normal(size=(6, 79)).astype("f")
        n = x.shape[1] * len(m.OFFSETS)
        d = 1 + m.DIM + m.ORDER * (m.ORDER + 1) // 2

        def values(*shape):
            return rng.normal(size=shape).astype("f")

        p = {
            "labels": ["a", "_"],
            "A": values(n, m.DIM),
            "center": values(n),
            "offsets": m.OFFSETS,
            "phone": values(d, 2),
            "phase": values(d, 6),
            "p_prior": values(2),
            "s_prior": values(6),
        }
        m.check(p, p["labels"], False)
        scores = m.evaluate(x, p)
        self.assertEqual(scores.shape, (6, 2, 3))
        self.assertTrue(np.isfinite(scores).all())
        with self.assertRaises(ValueError):
            m.check(p, p["labels"], True)
        with self.assertRaises(ValueError):
            m.check(p, p["labels"][::-1], False)
        p["p_prior"][0] = np.nan
        with self.assertRaises(ValueError):
            m.check(p, p["labels"], False)


if __name__ == "__main__":
    unittest.main()
