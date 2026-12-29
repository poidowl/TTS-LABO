"""Short exhaustive checks against the old scorer, independent of speech quality."""

import itertools
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from score8 import alignment, crosscounts
from stats5 import write_csv
from summary import edits
from verify8 import check_sources, read_pairs


class ScoreTests(unittest.TestCase):
    def test_ties_and_gaps(self):
        words = [
            s for n in range(5) for s in itertools.product(("a", "o", "k"), repeat=n)
        ]
        for x, y in itertools.product(words, repeat=2):
            record, ao, oa = crosscounts(x, y)
            self.assertEqual(record, edits(x, y))
            path = list(reversed(list(alignment(x, y))))
            self.assertEqual(tuple(i for i, _ in path if i is not None), x)
            self.assertEqual(tuple(j for _, j in path if j is not None), y)
            self.assertEqual((ao, oa), (path.count(("a", "o")), path.count(("o", "a"))))
        self.assertEqual(crosscounts("ao", "oa"), ((2, 2, 0, 0), 1, 1))
        self.assertEqual(crosscounts("ok", "ka"), ((2, 2, 0, 0), 0, 0))
        self.assertEqual(crosscounts("ok", "ak"), ((1, 1, 0, 0), 0, 1))
        self.assertEqual(crosscounts("a", ""), ((1, 0, 1, 0), 0, 0))

    def test_counts_round_trip(self):
        row = {
            "group": "original",
            "clip": 1,
            "method": "R8",
            "kind": "original",
            "guard": "pass",
            "mode": "raw",
            "length": 6,
            "errors": 4,
            "S": 2,
            "D": 2,
            "I": 0,
            "matches": 2,
            "a_o": 1,
            "o_a": 0,
        }
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "counts.csv"
            write_csv(path, [row])
            self.assertEqual(read_pairs(path), [row])

    def test_frozen_sources(self):
        check_sources()


if __name__ == "__main__":
    unittest.main()
