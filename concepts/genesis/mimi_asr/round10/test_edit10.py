"""Check local edit gains against complete, independent R4 rescoring."""

import itertools
import unittest

from edit10 import Gains
from summary import edits


class TestGains(unittest.TestCase):
    def test_exhaustive(self):
        sequences = [
            p for n in range(5) for p in itertools.product(("a", "o"), repeat=n)
        ]
        for ref, hyp in itertools.product(sequences, repeat=2):
            gain = Gains(ref, hyp)
            base = edits(ref, hyp)[0]
            self.assertEqual(gain.total, base)
            for i in range(len(hyp) + 1):
                if i < len(hyp):
                    self.assertEqual(
                        gain.remove(i), base - edits(ref, hyp[:i] + hyp[i + 1 :])[0]
                    )
                for x in ("a", "o", "cl"):
                    for r in [False, True]:
                        if i + int(r) <= len(hyp):
                            target = hyp[:i] + (x,) + hyp[i + int(r) :]
                            self.assertEqual(
                                gain.put(i, x, replace=r), base - edits(ref, target)[0]
                            )

    def test_bounds(self):
        g = Gains([], ["o"])
        self.assertEqual(g.remove(0), 1)
        with self.assertRaises(IndexError):
            g.put(-1, "a")
        with self.assertRaises(IndexError):
            g.remove(1)
        with self.assertRaises(IndexError):
            g.put(1, "a", replace=True)

    def test_repeated_vowels(self):
        g = Gains(["o"], ["o", "o"])
        self.assertEqual([g.remove(i) for i in (0, 1)], [1, 1])
        self.assertEqual(g.put(1, "o"), -1)
        self.assertEqual(g.put(1, "a", replace=True), 0)


if __name__ == "__main__":
    unittest.main()
