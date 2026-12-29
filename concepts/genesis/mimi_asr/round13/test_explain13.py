"""Compute complete trace costs independently of the beam."""

import unittest
from types import SimpleNamespace

import numpy as np
from causes13 import swap
from explain13 import ledger


class Expense(unittest.TestCase):
    def test_charges(self):
        g = SimpleNamespace(
            last=np.array([0, 1]),
            advance=np.array([[0, 1], [0, 1]]),
            cost=np.array([[0, 3], [1, 2]]),
        )
        s = SimpleNamespace(graph=g, labels=["_", "a"], pause=0)
        v = np.zeros((10, 2, 3))
        v[:, 1, :] = [1, 2, 3]
        v[:, 0, 0] = 4
        edge = np.full((11, 2, 2), 0.125)
        # Three segments. 5 frames -> 2 + 2 + 1, 4 -> 2 + 1 + 1.
        got = ledger(
            [("_", 0, 1), ("a", 1, 6), ("a", 6, 10)],
            s,
            [v, v * 0, v * 0],
            np.ones((5, 2)),
            edge,
            0.25,
        )
        np.testing.assert_allclose(got, [4 + 9 + 7, 0, 0, 6, 3, 0.375, 0.5])
        with self.assertRaises(ValueError):
            ledger([("a", 0, 3)], s, [v], np.ones((5, 2)), edge, 0.25)

    def test_counterfactual_cost(self):
        record = {
            "hyp": {"R10": ["a"], "R11": ["a"] * 22},
            "cost": {
                "R11": {"R10": [4, 1, 0, 1, 0, 0, 0], "R11": [4, -4, -3, 1, 0, 0, 0]}
            },
        }
        v = swap([record], "R11")
        self.assertEqual(v[1]["alone_flips"], 0)
        self.assertEqual(v[1]["revert_flips"], 1)
        self.assertEqual(v[2]["revert_flips"], 1)
        self.assertEqual(v[3]["revert_flips"], 0)
        record["cost"]["R11"]["R11"][5] = 0.01
        with self.assertRaises(ValueError):
            swap([record], "R11")


if __name__ == "__main__":
    unittest.main()
