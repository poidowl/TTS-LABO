"""Short sequences check audio sites and reference-only accounting."""

import itertools
import unittest

from edit10 import labels
from sites10 import proposals
from summary import edits


def trace(seq):
    return [(s, j * 8, j * 8 + 8) for j, s in enumerate(seq)]


class TestSites(unittest.TestCase):
    def test_pause(self):
        self.assertEqual(list(proposals(trace(["_", "k"]))), [])
        self.assertEqual(
            list(proposals(trace(["a", "_", "k"]))), [("V+", 0), ("cl+", 2)]
        )
        self.assertEqual(list(proposals(trace(["a", "cl", "_", "k"]))), [("V+", 0)])
        self.assertEqual(list(proposals(trace(["a", "_", "_", "k"]))), [("V+", 0)])
        self.assertEqual(
            list(proposals([("a", 0, 4), ("_", 4, 33), ("k", 33, 38)])), []
        )
        self.assertEqual(list(proposals([("a", 0, 5)])), [])
        self.assertEqual(list(proposals(trace(["o", "o", "o"]))), [("V-", 0)])

    def test_gaps(self):
        for hyp in itertools.product(("o", "_", "t", "cl"), repeat=4):
            tr = trace(hyp)
            for a in (["o", "cl", "t"], ["o", "o"], []):
                clean = [s for s in hyp if s != "_"]
                old = edits(a, clean)[0]
                results = list(labels(a, tr))
                self.assertEqual([(k, i) for k, i, _ in results], list(proposals(tr)))
                for k, i, g in results:
                    b = list(hyp)
                    if k.endswith("-"):
                        b.pop(i)
                    else:
                        b.insert(i, "cl" if k == "cl+" else hyp[i])
                    self.assertEqual(g, old - edits(a, [s for s in b if s != "_"])[0])


if __name__ == "__main__":
    unittest.main()
