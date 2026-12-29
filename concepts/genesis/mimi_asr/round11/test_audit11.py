"""Boundary coordinates are withheld when estimating alignment uncertainty."""

import unittest
from dataclasses import dataclass

import numpy as np
from audit11 import compare, realign


@dataclass
class Seed:
    labels: tuple
    durations: np.ndarray


class Audit(unittest.TestCase):
    def setUp(self):
        self.labels = ("_", "a", "i")
        self.row = [("a", 0, 3), ("i", 3, 8)]
        self.shift = [("a", 0, 6), ("_", 6, 7), ("i", 7, 8)]
        self.seed = Seed(self.labels, np.zeros((8, 3)))
        self.args = (
            self.seed,
            {"mean": np.zeros(3), "sd": np.ones(3)},
            self.row,
            np.ones(8),
            np.ones((8, 3)) / 3,
            np.ones((9, 3)) * 0.1,
            np.ones((9, 3)) * 0.1,
        )

    def test_only_reading_and_total_length_matter(self):
        x = realign(self.row, *self.args)
        y = realign(self.shift, *self.args)
        np.testing.assert_array_equal(x, y)
        with self.assertRaises(ValueError):
            realign([("a", 0, 9)], *self.args)

    def test_half_is_not_a_majority(self):
        x = np.zeros((8, 3, 3))
        x[:, 1, 1] = 0.5
        x[:, 2, 2] = 0.5
        np.testing.assert_array_equal(compare(self.row, self.labels, x), [8, 4, 8])
        x[1, 1, 1] = 0.6
        x[1, 2, 2] = 0.4
        np.testing.assert_allclose(compare(self.row, self.labels, x), [8, 4.1, 7])
        with self.assertRaises(ValueError):
            compare(self.row, self.labels, x[:-1])


if __name__ == "__main__":
    unittest.main()
