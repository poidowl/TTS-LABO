import unittest

import numpy as np

from link19 import link_votes
from mask19 import features, pairs, windows
from score19 import edits, outcomes


class Tests(unittest.TestCase):
    def test_no_centre(self):
        x = np.random.default_rng(19).normal(size=6000)
        a, b = 2000, 3800
        raw = windows(x, a, b)
        x[a:b] = 1e6
        np.testing.assert_array_equal(features(raw), features(windows(x, a, b)))
        x[a - 480 : b + 480] = 1e5
        np.testing.assert_array_equal(raw[1], windows(x, a, b)[1])
        self.assertFalse(np.array_equal(raw[0], windows(x, a, b)[0]))

    def test_pairing(self):
        k = ("i", "a")
        m = [(0, 2, k, "r"), (0, 4, k, "."), (1, 2, k, "."), (2, 1, ("i", "o"), ".")]
        self.assertEqual(list(pairs(m, m, {"r"})), [(0, [2])])
        self.assertEqual(list(pairs(m, m[1:], {"r"})), [])

    def test_context_index(self):
        parent = np.repeat(np.arange(9), 2)
        rule = np.tile(2 * np.arange(9)[:, None], (1, 3))
        rule[2, 1] += 1
        rule[3, 0] += 1
        x = np.zeros((6, len(parent)))
        x[1, 5] = 1
        x[2, 7] = 1
        a, b = link_votes(x, np.zeros(18), parent, rule, 2)
        for z in (a, b):
            self.assertGreater(z[2, 0, 1], 0)
            self.assertEqual(np.sum(z > 0), 1)
            self.assertTrue((z[:, :, 2] == 0).all() and (z[:, 2, :] == 0).all())
            self.assertTrue((z[[0, -1]] == 0).all())
        rule[3, 0] = 0
        with self.assertRaises(ValueError):
            link_votes(x, np.zeros(18), parent, rule, 2)

    def test_edit_tie(self):
        self.assertEqual(edits(["a", "a"], ["a"]), (1, 0, 1, 0))
        self.assertNotIn("<del>", outcomes(["a", "a"], ["a"])[2])
        self.assertEqual(outcomes(["a", "r", "a"], ["a", "a"])[2][1], "<del>")
