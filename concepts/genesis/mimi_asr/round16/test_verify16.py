"""Stress the public replay with truncated, mismatched and impossible rows."""

import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "round05"))
import verify16

HERE = Path(__file__).resolve().parent


class Verification(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.spec = json.loads((HERE / "freeze.json").read_text())
        cls.rows = verify16.read(HERE / "results" / "rows.csv")

    def test_complete(self):
        groups = verify16.check(self.rows, self.spec)
        self.assertEqual(len(groups["ambient"]), 240)
        self.assertEqual(len(groups["mixed"]), 118)

    def test_guard(self):
        for change in (
            {"R13": "1"},
            {"joint": "0", "R16": "1"},
            {"lag": "2"},
            {"a": "999999"},
            {"length": "1", "D": "1"},
            {"block": "9000"},
            {"fold": "4"},
            {"I": "-1"},
        ):
            changed = [{**self.rows[0], **change}, *self.rows[1:]]
            with self.subTest(change=change), self.assertRaises(ValueError):
                verify16.check(changed, self.spec)
        with self.assertRaises(ValueError):
            verify16.check(self.rows[:-1], self.spec)
        with self.assertRaises(ValueError):
            verify16.check([*self.rows, self.rows[-1]], self.spec)

    def test_zero_baseline(self):
        rs = [
            {
                "block": 0,
                "phones": 0,
                "a": 0,
                "length": 1,
                "S": 0,
                "D": 1,
                "I": 0,
                "R16": 1,
            }
        ]
        row = verify16.summarize(rs, "field15", "R16", self.spec)
        self.assertEqual(row["errors"], 1)
        self.assertEqual(row["changed"], 0)
        self.assertEqual(row["delta_pp"], 0.0)

    def test_unacceptable_suppression(self):
        rows = [
            {"group": g, "method": "R16", "changed": 0}
            for g in ("field15", "original", "mixed")
        ]
        rows.extend(
            [
                {"group": "ambient", "method": "R13", "active": 100, "phones": 500},
                {
                    "group": "ambient",
                    "method": "R16",
                    "active": 49,
                    "phones": 249,
                    "high": -1.0,
                },
            ]
        )
        self.assertTrue(verify16.passed(rows))
        for change in ({"active": 50}, {"phones": 250}, {"high": 0.0}):
            self.assertFalse(verify16.passed([*rows[:-1], {**rows[-1], **change}]))
        for r in rows[:3]:
            r["changed"] = 1
            self.assertFalse(verify16.passed(rows))
            r["changed"] = 0


if __name__ == "__main__":
    unittest.main()
