"""Check likelihood ratios, selection and per-recording isolation independently."""

import unittest

import numpy as np
import transitions8 as tr


class PairTest(unittest.TestCase):
    def test_ownership(self):
        rows = [
            [("z", 0, 2), ("a", 2, 4)],
            [("a", 0, 2), ("_", 2, 3), ("a", 3, 4), ("z", 4, 5)],
        ]
        x = np.arange(9)[:, None]
        z, tags = tr.examples(x, rows, ["z", "_", "a"], 1)
        np.testing.assert_equal(tags, [2, 6])
        np.testing.assert_equal(z, [[0, 0, 0, 1, 2, 3, 3, 3], [4, 4, 6, 7, 8, 8, 8, 8]])
        for bad in (x[1:], np.append(x, 9)[:, None]):
            with self.assertRaises(ValueError):
                tr.examples(bad, rows, ["z", "_", "a"], 1)
        rows[0][1] = ("a", 1, 4)
        with self.assertRaises(ValueError):
            tr.examples(x, rows, ["z", "_", "a"], 1)

    def test_ratios(self):
        # 00, 01, 10 have evidence. 11 has marginals only. 2 is absent. 3 is pause.
        prior = np.array([0.20, 0.30, 0.50])
        obs = np.array([0.15, 0.50, 0.35])
        x = np.log([prior, obs]) + np.array([3000, -6000])[:, None]
        pair, parts = tr.contrasts(x, np.log(prior), np.array([0, 1, 4]), 4, 3)
        np.testing.assert_allclose(pair[0], 0, atol=1e-10)
        np.testing.assert_allclose(parts[0], 0, atol=1e-10)
        np.testing.assert_allclose(
            (pair + parts)[1].ravel()[[0, 1, 4]], np.log(prior / obs)
        )
        self.assertAlmostEqual(parts[1, 1, 1], np.log(0.5 / 0.35) + np.log(0.3 / 0.5))
        self.assertAlmostEqual(parts[1, 0, 2], np.log(0.5 / 0.65))
        self.assertEqual(pair[1, 1, 1], 0)
        for a in (parts, pair):
            np.testing.assert_equal(a[:, 3, :], 0)
            np.testing.assert_equal(a[:, :, 3], 0)

    def test_end_to_end(self):
        rows = [[("k", 0, 2), ("a", 2, 4), ("k", 4, 6)]] * 38
        u = np.random.default_rng(33).normal(size=(6 * len(rows), 54)).astype("f")
        labels = ["a", "k", "_"]
        model = tr.fit(u, rows, labels)
        tr.validate(model, labels)
        for arr in tr.evidence(u[:9], model):
            self.assertEqual(arr.shape, (10, 3, 3))
            self.assertLessEqual(float(abs(arr).max()), 14.0)
        with self.assertRaises(ValueError):
            tr.validate(model, labels[::-1])
        with self.assertRaises(ValueError):
            tr.validate({**model, "select": np.array([0, 1])}, labels)


if __name__ == "__main__":
    unittest.main()
