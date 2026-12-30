"""Sanity checks on the labelled control. No corpus, weights or WAV required."""

import unittest

from vowels13 import midpoint, vowels


class Controls(unittest.TestCase):
    def test_crop_threshold(self):
        rows = ["0 1000000 s-a+x", "1000000 1999999 a-o+x", "1999999 3000000 o-U+x"]
        self.assertEqual(list(vowels(rows, 14400)), [("a", 0, 4800)])

    def test_bad_boundary(self):
        with self.assertRaises(ValueError):
            list(vowels(["0 1000000 x-a+x", "1000300 2000000 x-i+x"], 9600))
        with self.assertRaises(ValueError):
            list(vowels(["0 2000000 x-a+x"], 9521))

    def test_midpoint_tie(self):
        seq = [("a", 0, 10), ("_", 10, 11), ("o", 11, 20)]
        self.assertEqual(midpoint(seq, 0, 9599), "a")
        self.assertEqual(midpoint(seq, 0, 9600), "_")
        self.assertEqual(midpoint(seq, 960, 9600), "o")
        self.assertIsNone(midpoint(seq, 9600, 12100))


if __name__ == "__main__":
    unittest.main()
