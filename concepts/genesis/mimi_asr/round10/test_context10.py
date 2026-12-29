"""Compare compiled suffix transitions against direct counting on symbol lists."""

import itertools
import unittest
from collections import Counter, defaultdict

import numpy as np
from context10 import build, fit


def rows(*texts):
    return [[(q, i, i + 1) for i, q in enumerate(text)] for text in texts]


def naive(segs, alphabet, width, minimum, continuation):
    p = alphabet.index("_")
    counts = defaultdict(Counter)
    left = defaultdict(set)
    for arr in segs:
        tail = (p,)
        for s, _, _ in arr:
            x = alphabet.index(s)
            for d in range(3, min(width, len(tail)) + 1):
                before = tail[-d - 1] if len(tail) > d else None
                key = tail[-d:]
                counts[key][x] += 1
                left[key, x].add(before)
            tail = (p,) if x == p else (*tail, x)
    result = {}
    for h, freq in counts.items():
        if sum(freq.values()) >= minimum:
            result[h] = np.array(
                [
                    len(left[h, k]) if continuation and len(h) < width else freq[k]
                    for k in range(len(alphabet))
                ],
                float,
            )
    return result


def expected(tail, counts, seed, p, discount):
    if len(tail) == 1:
        val = np.exp(-seed[p, p])
        val[p] = 1.0
        return val
    val = np.exp(-seed[tail[-2], tail[-1]])
    for d in range(3, len(tail) + 1):
        if tail[-d:] in counts:
            f = counts[tail[-d:]]
            keep = np.maximum(0, f - discount)
            val = (keep + (f.sum() - keep.sum()) * val) / f.sum()
    return val


class ContextTests(unittest.TestCase):
    def setUp(self):
        self.alphabet = ["o", "_", "k"]
        rng = np.random.default_rng(123)
        a = rng.random((3, 3, 3)) + 0.1
        a[:, 1] = a[1, 1]
        self.base = -np.log(a / a.sum(2, keepdims=True))
        self.train = rows("kokoko__ko", "kokoko", "okokoo", "_kokoko", "ooooo", "okok")

    def test_paths(self):
        for depth, minimum, distinct in itertools.product(
            [2, 4, 6], [1, 3], [True, False]
        ):
            model = fit(self.train, self.alphabet, depth, minimum, distinct)
            g = build(self.base, model)
            freq = naive(self.train, self.alphabet, depth, minimum, distinct)
            self.assertEqual(len(g.last), 1 + 3 * 2 + len(freq))

            # All histories, including unseen sequences and pause resets.
            def walk(tail, state, left, g=g, freq=freq):
                self.assertEqual(g.last[state], tail[-1])
                np.testing.assert_allclose(
                    np.exp(-g.cost[state]),
                    expected(tail, freq, self.base, 1, 0.85),
                    atol=1e-12,
                )
                if left:
                    for y in range(3):
                        if y == 1:
                            self.assertEqual(g.advance[state, y], 0)
                        else:
                            walk((*tail, y), g.advance[state, y], left - 1)

            walk((1,), 0, 7)

    def test_missing_training_is_backoff(self):
        m = fit([], self.alphabet, 6)
        g = build(self.base, m)
        self.assertEqual(len(g.last), 7)
        self.assertTrue(np.all(g.advance[:, 1] == 0))
        self.assertEqual(g.cost[0, 1], 0.0)

    def test_reject_bad_tables(self):
        for depth in [1, 9]:
            with self.assertRaises(ValueError):
                fit(self.train, self.alphabet, depth)
        with self.assertRaises(ValueError):
            fit(self.train, self.alphabet, 5, 0)
        with self.assertRaises(ValueError):
            fit(rows("xo"), self.alphabet, 5)
        with self.assertRaises(ValueError):
            fit([], ["o", "k"])
        m = fit(self.train, self.alphabet, 5, 1)
        for change in [
            {"count": -m["count"]},
            {"keys": m["keys"][::-1]},
            {"depth": 2},
            {"labels": ["o", "o", "_"]},
            {"keys": np.array([3 * 4**3], np.int64), "count": np.ones(1, np.int64)},
        ]:
            with self.assertRaises(ValueError):
                build(self.base, {**m, **change})
        bad = self.base.copy()
        bad[0, 1, 2] = 0.0
        with self.assertRaises(ValueError):
            build(bad, m)
        with self.assertRaises(ValueError):
            build(self.base, m, np.nan)


if __name__ == "__main__":
    unittest.main()
