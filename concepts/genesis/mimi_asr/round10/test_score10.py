"""The new counts must partition real gaps and preserve all prior edit ties."""

import itertools
import unittest

import verify9
import verify10
from score8 import crosscounts
from score10 import diagnostic


class DiagnosticTests(unittest.TestCase):
    def test_ties(self):
        values = [
            x
            for n in range(4)
            for x in itertools.product(("o", "a", "cl", "k"), repeat=n)
        ]
        for x, y in itertools.product(values, repeat=2):
            basic, info = diagnostic(x, y)
            counts, ao, oa = crosscounts(x, y)
            self.assertEqual(counts[1:], (basic["S"], basic["D"], basic["I"]))
            self.assertEqual((ao, oa), (info["a_o"], info["o_a"]))
            for gap in ("D", "I"):
                self.assertLessEqual(
                    info[gap + "_cl"] + info[gap + "_vowel"], basic[gap]
                )

    def test_counts(self):
        for f in ["D", "I"]:
            x = ["k", "i", "u", "e", "cl"]
            _, extra = diagnostic(x, []) if f == "D" else diagnostic([], x)
            self.assertEqual(extra[f + "_cl"], 1)
            self.assertEqual(extra[f + "_vowel"], 3)
        _, extra = diagnostic(["u", "cl", "t"], ["u", "t"])
        self.assertEqual(extra["D_cl"], 1)
        self.assertEqual(extra["I_cl"], 0)

    def test_invalid_rows(self):
        row = dict.fromkeys(verify9.COLUMNS | set(verify10.GAPS), 0)
        self.assertEqual(set(verify10.stripped(row)), verify9.COLUMNS)
        for changes in [
            {"D": 1, "D_cl": 1, "D_vowel": 1},
            {"I_cl": -1},
            {"unknown": 0},
        ]:
            with self.assertRaises(ValueError):
                verify10.stripped({**row, **changes})
        del row["I_vowel"]
        with self.assertRaises(ValueError):
            verify10.stripped(row)


if __name__ == "__main__":
    unittest.main()
