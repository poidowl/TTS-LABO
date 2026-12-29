"""Detect data mismatches using a tiny invented example, separate from recognition."""

import json
import tempfile
import unittest
from pathlib import Path

import run14
import verify14
from score13 import measure
from stats5 import write_csv


class Audit(unittest.TestCase):
    def setUp(self):
        spec = run14.protocol()
        spec.update(sizes={"field14": 2}, references={"field14": 4}, bootstrap=40)
        self.spec = spec
        self.rows = []
        for i in range(2):
            rec = {
                "kind": "field14",
                "modes": {k: "raw" for k in spec["methods"]},
                "guard": "pass",
                "used": [],
                "pred": {k: ["a", "a"] for k in spec["methods"]},
            }
            if i:
                rec["used"] = ["R13", "R14"]
                for k in rec["used"]:
                    rec["modes"][k] = "fixed"
                rec["pred"]["R14"] = ["a", "o"]
            for k in spec["methods"]:
                self.rows.append(measure("field14", i, rec, ["a", "o"], k))

    def test_cumulative(self):
        got = verify14.summarize(self.rows, self.spec)
        r = next(
            row for row in got if row["method"] == "R14" and row["baseline"] == "R13"
        )
        self.assertEqual(
            (r["PER"], r["delta_pp"], r["wins"], r["ties"], r["losses"]),
            (25.0, -25.0, 1, 1, 0),
        )
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            write_csv(folder / "paired.csv", self.rows)
            self.assertEqual(verify14.read(folder), self.rows)

    def test_wrong_source(self):
        meta = {"key": "0000.wav", "protocol": self.spec, "input": "x"}
        rec = {
            **meta,
            "pred": {k: [] for k in self.spec["methods"]},
            "modes": {k: "raw" for k in self.spec["methods"]},
            "guard": "low",
            "used": [],
        }
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "0.json"
            p.write_text(json.dumps(rec))
            self.assertEqual(run14.read(p, meta), rec)
            with self.assertRaises(ValueError):
                run14.read(p, {**meta, "input": "y"})

    def test_refuse_partial_and_corrupt_rows(self):
        for change in (
            {"length": 10},
            {"I": 3},
            {"guard": "low"},
            {"runs": 2},
            {"clip": 1},
            {"adjusted": 1},
        ):
            bad = [dict(r) for r in self.rows]
            bad[0].update(change)
            with self.assertRaises(ValueError):
                verify14.summarize(bad, self.spec)
        with self.assertRaises(ValueError):
            verify14.summarize(self.rows[:-1], self.spec)
        # Increment one valid-looking count in an unchanged pair.
        bad = [dict(r) for r in self.rows]
        bad[6]["longest_a"] = 1
        with self.assertRaises(ValueError):
            verify14.summarize(bad, self.spec)


if __name__ == "__main__":
    unittest.main()
