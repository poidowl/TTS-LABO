"""Rhythm tests using synthetic intervals and probability sums."""

import unittest
from dataclasses import dataclass

import numpy as np
from rhythm import fit_lengths, history, smooth, tempo, timed


@dataclass
class Seed:
    labels: tuple
    durations: np.ndarray


class RhythmTest(unittest.TestCase):
    def setUp(self):
        self.labels = ("_", "a", "k")
        self.rows = [
            [("_", 0, 1), ("a", 1, 6), ("k", 6, 9), ("a", 9, 14), ("_", 14, 18)]
        ] * 4
        self.mean, self.sd = fit_lengths(self.rows, self.labels)

    def test_rate(self):
        raw = self.rows[0]
        self.assertAlmostEqual(tempo(raw, self.labels, self.mean), 0)
        slow = [(s, a * 2, b * 2) for s, a, b in raw]
        self.assertAlmostEqual(tempo(slow, self.labels, self.mean), 3 * np.log(2) / 7)
        self.assertEqual(tempo([("_", 0, 100)], self.labels, self.mean), 0)
        self.assertLess(tempo([("k", 0, 500)], self.labels, self.mean), 0.2)
        with self.assertRaises(ValueError):
            tempo([("a", 3, 3)], self.labels, self.mean)

    def test_pause_and_minimum(self):
        seed = Seed(self.labels, np.ones((20, 3)) * 0.5)
        cost = timed(seed, self.mean, self.sd, np.log(2), 1).durations
        np.testing.assert_equal(cost[:, 0], seed.durations[:, 0])
        self.assertTrue(np.isinf(cost[:2, 1:]).all())
        self.assertEqual(cost[:, 1].argmin() + 1, 10)
        self.assertEqual(cost[:, 2].argmin() + 1, 6)

    def test_history(self):
        probs = np.exp(-history(self.rows, self.labels))
        np.testing.assert_allclose(probs.sum(-1), 1)
        self.assertTrue((probs > 0).all())
        np.testing.assert_allclose(probs[0, 0], probs[2, 0])
        self.assertGreater(probs[1, 2, 1], probs[1, 2, 2])

    def test_empty_rows_and_small_counts(self):
        a = smooth(np.array([[0, 2, 1], [0, 0, 0]]), np.array([0.2, 0.3, 0.5]), 1.6)
        np.testing.assert_allclose(a, [[0.52 / 3, 1.18 / 3, 1.3 / 3], [0.2, 0.3, 0.5]])


if __name__ == "__main__":
    unittest.main()
