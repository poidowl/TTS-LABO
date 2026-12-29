"""Brute-force all alignments of small strings to check hit/miss ambiguity."""

import unittest
from itertools import product

from overlap import certainty, outcomes


def brute(x, y):
    answers = []

    def visit(i, j, cost, matches):
        if i == len(x) and j == len(y):
            answers.append((cost, matches))
        if i < len(x):
            visit(i + 1, j, cost + 1, matches + [1])
            if j < len(y):
                err = int(x[i] != y[j])
                visit(i + 1, j + 1, cost + err, matches + [err])
        if j < len(y):
            visit(i, j + 1, cost + 1, matches)

    visit(0, 0, 0, [])
    best = min(v[0] for v in answers)
    possible = [y for k, y in answers if k == best]
    return best, [r[0] if len(set(r)) == 1 else 2 for r in zip(*possible, strict=True)]


class Match(unittest.TestCase):
    def test_enumeration(self):
        strings = [s for n in range(4) for s in product(("a", "ka"), repeat=n)]
        for x, y in product(strings, repeat=2):
            with self.subTest(x=x, y=y):
                best, a = certainty(x, y)
                self.assertEqual((best, a.tolist()), brute(x, y))

    def test_causes(self):
        self.assertEqual(outcomes("xy", "x")[2], [None, "<del>"])
        self.assertEqual(outcomes("x", "yy")[2], ["y"])
        self.assertEqual(outcomes("x", "yz")[2], ["<amb>"])
        self.assertEqual(outcomes("xy", "z")[2], ["<amb>", "<amb>"])
        self.assertEqual(outcomes("xx", "x")[2], [None, None])

    def test_repeats(self):
        # One a really was missed, but neither position can be blamed.
        self.assertEqual(certainty(["a", "a"], ["a"])[1].tolist(), [2, 2])
        # Insertion-only ambiguity does not imply reference-position ambiguity.
        self.assertEqual(certainty(["a"], ["a", "a"])[1].tolist(), [0])


if __name__ == "__main__":
    unittest.main()
