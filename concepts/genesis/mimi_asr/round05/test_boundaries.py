"""Numerical checks using invented arrays, no published voice data."""

import unittest

import numpy as np
from boundaries import collect, evidence, fit


class BoundaryTest(unittest.TestCase):
    def setUp(self):
        self.labels = ["a", "_", "b", "c"]
        self.rng = np.random.default_rng(1701)
        self.u = self.rng.normal(size=(320, 3)).astype("f")
        self.seg = [[("a", 0, 3), ("b", 3, 8)], [("b", 0, 4), ("a", 4, 8)]] * 20

    def test_endpoints_cannot_cross_an_utterance(self):
        u = np.array([[1.0], [2.0], [4.0], [8.0]])
        row = [("a", 0, 1), ("b", 1, 2)]
        x, left, right = collect(u, [row, row], self.labels, 1)
        np.testing.assert_equal(x, [[1, 1, 1, 2, 2, 2], [4, 4, 4, 8, 8, 8]])
        np.testing.assert_equal(left, [0, 0])
        np.testing.assert_equal(right, [2, 2])

    def test_bad_segmentation(self):
        for rows in [
            [],
            [[]],
            [[("a", 0, 1), ("b", 2, 320)]],
            [[("a", 0, 1), ("b", 1, 3)]],
            [[("b", 0, 320), ("a", 320, 320)]],
        ]:
            with self.assertRaises(ValueError):
                collect(self.u, rows, self.labels, 1)
        with self.assertRaises(ValueError):
            fit(self.u, self.seg, ["a", "b"], 2, 4)

    def test_unsupported_and_pause(self):
        pack = fit(self.u, self.seg, self.labels, 2, 4)
        pair, marginal = evidence(self.u[:7], pack)
        np.testing.assert_equal(pack["good"], [2, 8])
        self.assertEqual(pair.shape, (8, 4, 4))
        np.testing.assert_equal(pair[:, :, 3], 0.0)
        for score in (pair, marginal):
            np.testing.assert_equal(score[:, 1, :], 0.0)
            np.testing.assert_equal(score[:, :, 1], 0.0)
            self.assertLessEqual(abs(score).max(), 22.0)
        self.assertGreater(abs(marginal[:, 0, 3]).max(), 0.0)

    def test_no_supported_pairs(self):
        pack = fit(self.u[:16], self.seg[:2], self.labels, 1, 2)
        pair, marginal = evidence(self.u[:4], pack)
        np.testing.assert_equal(pair, 0.0)
        self.assertTrue(np.isfinite(marginal).all())

    def test_full_quadratic_form(self):
        pack = fit(self.u, self.seg, self.labels, 2, 4)
        pair, marginal = evidence(self.u, pack)
        t = 7
        x = self.u[[3, 5, 6, 7, 8, 10], :2].ravel()
        z = (x - pack["center"]) @ pack["A"]

        def nll(j):
            v = z - pack["mean"][j]
            return (pack["det"][j] + 26 * np.log1p((v @ pack["inv"][j] @ v) / 22)) / 2

        base = nll(-1)
        lhs = nll(2)
        rhs = nll(2 + 4 + 2)
        self.assertAlmostEqual(
            pair[t, 0, 2], np.clip(nll(0) - lhs - rhs + base, -22, 22), places=4
        )
        self.assertAlmostEqual(
            marginal[t, 0, 2], np.clip(lhs + rhs - 2 * base, -22, 22), places=4
        )


if __name__ == "__main__":
    unittest.main()
