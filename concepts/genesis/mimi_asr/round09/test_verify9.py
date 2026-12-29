"""Inspect the row-level checks on generated counts and historical measurements."""

import unittest
from pathlib import Path

import verify9 as v
from verify8 import read_pairs


def examples(panel):
    return [
        {
            "group": g,
            "clip": i,
            "kind": kind,
            "guard": "pass",
            "mode": "raw",
            "method": m,
            "length": n,
            "errors": 0,
            "S": 0,
            "D": 0,
            "I": 0,
            "matches": n,
            "a_o": 0,
            "o_a": 0,
        }
        for g, kinds in v.conditions(panel, v.SPEC).items()
        for n in [0 if g in ("nonspeech", "controls") else 3]
        for i, kind in enumerate(kinds)
        for m in v.SPEC["plans"]
    ]


class CheckCounts(unittest.TestCase):
    def setUp(self):
        self.panel = {"clips": 2, "phones": 6}
        self.rows = examples(self.panel)

    def check(self, rows):
        return v.pairs(rows, panel=self.panel)

    def test_coverage(self):
        self.check(self.rows)
        for bad in (self.rows[:-1], self.rows + self.rows[:1]):
            with self.assertRaises(ValueError):
                self.check(bad)

    def test_counts_and_columns(self):
        for bad in [
            {"clip": 100},
            {"length": 2},
            {"errors": 1},
            {"a_o": 1},
            {"matches": 1},
            {"I": -1, "errors": -1},
            {"unplanned": 1},
            {"kind": "other"},
            {"mode": "fixed"},
            {"guard": "tone"},
        ]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                self.check([{**self.rows[0], **bad}, *self.rows[1:]])

    def test_rejection_is_scored(self):
        original = [r for r in self.rows if r["group"] == "original" and not r["clip"]]
        for r in original:
            r.update(guard="low", errors=3, D=3, matches=0)
        self.check(self.rows)
        original[0].update(errors=2, D=2, matches=1)
        with self.assertRaises(ValueError):
            self.check(self.rows)

    def test_route(self):
        _, data = self.check(self.rows)
        data["original", 0, "R9"].update(errors=1, I=1)
        with self.assertRaisesRegex(ValueError, "wrong acoustic"):
            self.check(self.rows)
        data["original", 0, "strong"].update(errors=1, I=1)
        self.check(self.rows)
        for r in self.rows:
            if r["group"] == "original":
                r["mode"] = "tracking"
        with self.assertRaisesRegex(ValueError, "wrong acoustic"):
            self.check(self.rows)
        data["original", 0, "unit"].update(errors=1, I=1)
        self.check(self.rows)

    def test_history(self):
        prior = Path(__file__).resolve().parent.parent / "round08/results/paired.csv"
        data = {}
        for r in read_pairs(prior):
            if r["method"] == "pairs_only":
                r["method"] = "unadjusted"
            data[r["group"], r["clip"], r["method"]] = r
        self.assertEqual(v.repeats(data), 544)
        data["tune5", 0, "unadjusted"]["I"] += 1
        with self.assertRaisesRegex(ValueError, "prior mismatch"):
            v.repeats(data)


if __name__ == "__main__":
    unittest.main()
