"""Run with just the published anonymous data and NumPy."""

import unittest

from compare import read
from score_retry import HERE, check, stats


class MatchedRetry(unittest.TestCase):
    def test_complete(self):
        check("original")

    def test_duplicate_and_impossible(self):
        rows = list(read(HERE / "original-retry.csv"))
        with self.assertRaises(ValueError):
            stats("original", rows[:-1])
        for patch in (
            {"clip": "1"},
            {"warm_segments": "-1"},
            {"length": "1"},
            {"errors": "9999"},
            {"S": "-1"},
            {"method": "Whisper"},
        ):
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                stats("original", [{**rows[0], **patch}, *rows[1:]])


if __name__ == "__main__":
    unittest.main()
