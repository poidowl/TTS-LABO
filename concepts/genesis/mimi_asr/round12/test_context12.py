"""Mathematical and input checks. Accuracy needs a separate held recording."""

import inspect
import unittest

import context12 as c
import numpy as np


class TestContext(unittest.TestCase):
    def test_tied_and_direction(self):
        labels = ["_", "a", "o"]
        y = np.repeat(np.arange(9), 12)
        left = np.tile(np.repeat([0, 1, 2], 4), 9)
        right = np.tile([0, 1, 2], 36)
        used = np.where(y % 3 == 0, left, right)
        x = np.repeat(used[:, None], c.DIM, axis=1).astype(float)
        values, parent, rule = c.tied(x, y, left, right, labels, minimum=2)
        np.testing.assert_array_equal(parent[values], y)
        np.testing.assert_array_equal(rule[y, used], values)
        self.assertEqual(len(parent), 21)
        self.assertEqual(len(np.unique(rule[:3])), 3)
        plain, p, r = c.tied(x, y, left, right, labels, split=False)
        np.testing.assert_array_equal(plain, y)
        np.testing.assert_array_equal(p, np.arange(9))
        np.testing.assert_array_equal(r, np.broadcast_to(p[:, None], (9, 3)))
        for invalid in [y * 0, y - 1, y + 2]:
            with self.assertRaises(ValueError):
                c.tied(x, invalid, left, right, labels)

    def test_rare(self):
        ids = np.array([2, 1, 1, 1, 2, 3, 1])
        x = np.array([4, 10, 10, 9, 4, 123, 11])[:, None]
        g = c.groups(x, ids, 4, minimum=2)
        self.assertNotEqual(g[2], g[1])
        self.assertEqual(g[0], g[1])
        self.assertEqual(g[3], g[1])
        np.testing.assert_array_equal(c.groups(x, ids, 4, minimum=7), np.zeros(4))
        with self.assertRaises(ValueError):
            c.groups(x, ids, 2)

    def test_integrate_not_best(self):
        pa = np.array([0, 0, 1])
        p = np.log([0.2, 0.2, 0.6])
        x = np.array([[1.0, 2.0, 0.0], [1000, 1000, 1000], [-1000, -1000, -1000]])
        r = c.collapse(x, p, pa)
        actual = np.log([0.2 * np.exp(1) + 0.2 * np.exp(2), 0.6]) - 0.2 * np.log(
            [0.4, 0.6]
        )
        np.testing.assert_allclose(r[0], actual)
        for j, value in [(1, 1000), (2, -1000)]:
            np.testing.assert_allclose(r[j], value + 0.8 * np.log([0.4, 0.6]))
        one = np.log([0.4, 0.6])
        joint = x[:, :2]
        split = joint[:, [0, 0, 1]]
        np.testing.assert_allclose(
            c.collapse(split, p, pa), c.collapse(joint, one, np.arange(2))
        )

    def test_seed_and_exclusion(self):
        y = np.tile(np.arange(9), 48)
        a = c.selection(y, 200, 0, 160)
        self.assertEqual(len(np.unique(a)), 160)
        self.assertLess(a.max(), 200)
        np.testing.assert_array_equal(a, c.selection(y, 200, 0, 160))
        with self.assertRaises(ValueError):
            c.selection(y, 200, 0, 201)

    def test_table(self):
        names = ["a", "_"]
        d = 1 + c.DIM + c.ORDER * (c.ORDER + 1) // 2
        w = np.zeros((d, 6), dtype="f")
        pri = np.log(np.full(6, 1 / 6))
        r = np.repeat(np.arange(6)[:, None], 2, axis=1)
        pack = {"W": w, "parent": np.arange(6), "rule": r, "lp": pri, "labels": names}
        c.validate(pack, names)
        for invalid in [
            {"W": w[:-1]},
            {"rule": r[::-1]},
            {"parent": -np.arange(6)},
            {"lp": pri + 1},
            {"labels": names[::-1]},
        ]:
            with self.assertRaises(ValueError):
                c.validate({**pack, **invalid}, names)
        self.assertEqual(list(inspect.signature(c.evidence).parameters), ["z", "model"])
        z = np.zeros((4, c.DIM))
        np.testing.assert_allclose(c.evidence(z, pack), -1.7 * 0.8 * np.log(1 / 6))
        z[1, 0] = np.nan
        with self.assertRaises(ValueError):
            c.evidence(z, pack)


if __name__ == "__main__":
    unittest.main()
