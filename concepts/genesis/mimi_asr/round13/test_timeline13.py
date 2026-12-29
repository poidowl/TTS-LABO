"""A report must never turn silence removal into evidence of adjacency."""

import unittest

from gaps13 import count
from timeline13 import runs


def timeline(labels):
    return [(s, 6 * i, 6 * i + 6) for i, s in enumerate(labels)]


class Pauses(unittest.TestCase):
    def test_chatter(self):
        t = timeline("a_" * 25)
        line = count([t])
        self.assertEqual(
            (line["runs"], line["clips_with_direct"], line["solid_runs"]), (1, 0, 0)
        )
        self.assertEqual((line["pause_segments"], line["pause_frames"]), (24, 144))
        self.assertEqual((line["longest_direct"], line["tokens"]), (1, 25))

    def test_direct(self):
        t = timeline("_" + "a" * 24 + "__a" + "i" + "a" * 19 + "i" + "a" * 20)
        r = list(runs(t))
        self.assertEqual([v["longest"] for v in r], [24, 20])
        self.assertEqual([v["pauses"] for v in r], [2, 0])
        self.assertEqual([v["left"] for v in r], [True, False])
        self.assertEqual([v["right"] for v in r], [False, True])
        self.assertEqual(count([t])["solid_runs"], 1)

    def test_gap(self):
        with self.assertRaises(ValueError):
            list(runs([("a", 0, 1), ("a", 2, 3)]))

    def test_internal(self):
        self.assertEqual(count([timeline("s" + "a" * 22 + "i")])["internal"], 1)


if __name__ == "__main__":
    unittest.main()
