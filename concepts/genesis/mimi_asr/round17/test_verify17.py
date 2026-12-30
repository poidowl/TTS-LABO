"""Public recount rejects missing pairs, inconsistent masks and impossible totals."""

import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "round05"))
import verify17 as v


class Counts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.spec = json.loads((HERE / "freeze.json").read_text())
        cls.rows = v.read(HERE / "results" / "rows.csv")

    def test_recount(self):
        totals = v.report(self.rows)
        self.assertEqual(
            [{k: str(x) for k, x in r.items()} for r in totals],
            v.read(HERE / "results" / "totals.csv"),
        )

    def test_pairs(self):
        for damaged in (self.rows[1:], self.rows + [self.rows[0]]):
            with self.assertRaises(ValueError):
                v.check(damaged, self.spec)
        for field, val in (
            ("phones", "3333"),
            ("mid_S", "-1"),
            ("group", "bogus"),
            ("veto", "2"),
            ("length", "0"),
            ("outside", "1"),
        ):
            with self.subTest(field=field), self.assertRaises(ValueError):
                v.check([{**self.rows[0], field: val}, *self.rows[1:]], self.spec)
        index = next(
            i
            for i, r in enumerate(self.rows)
            if r["group"] == "bed" and r["method"] == "R17"
        )
        rows = self.rows.copy()
        rows[index] = {**rows[index], "carrier": str(1 - int(rows[index]["carrier"]))}
        with self.assertRaises(ValueError):
            v.check(rows, self.spec)

    def test_lost_speech_invalidates_an_apparent_win(self):
        rows = []
        for g in self.spec["groups"]:
            for m in self.spec["comparison"]:
                old = m == "R16"
                rows.append(
                    {
                        "group": g,
                        "method": m,
                        "errors": 30 if old else 5,
                        "phones": 100 if old else 10,
                        "high": -1,
                        "mid_S": 1,
                        "mid_D": 0,
                        "mid_errors": 1,
                        "lost": 0,
                    }
                )
        self.assertTrue(v.passed(rows))
        for group, key in (
            ("mixed10", "lost"),
            ("mixed0", "lost"),
            ("mixed10", "mid_D"),
            ("quiet", "lost"),
            ("full", "lost"),
            ("bed", "high"),
        ):
            changed = [
                {**r, key: 1} if r["method"] == "R17" and r["group"] == group else r
                for r in rows
            ]
            self.assertFalse(v.passed(changed))


if __name__ == "__main__":
    unittest.main()
