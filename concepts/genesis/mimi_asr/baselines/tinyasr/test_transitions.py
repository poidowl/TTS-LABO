"""Check the post-hoc partitions with public counts and alignment ties."""

import csv
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent


def rows(name):
    with (HERE / name).open(newline="") as f:
        return list(csv.DictReader(f))


class Partitions(unittest.TestCase):
    def test_counts(self):
        table = rows("transitions.csv")
        stable = next(r for r in table if r["value"] == "stable")
        cols = [k for k in stable if k.split("_")[0] in ("hit", "miss", "tie")]
        self.assertEqual(len(cols), 9)
        for r in table:
            self.assertEqual(sum(int(r[k]) for k in cols), int(r["positions"]))
        for name in ("noise", "phone"):
            for k in cols:
                self.assertEqual(
                    sum(int(r[k]) for r in table if r["group"] == name), int(stable[k])
                )
        errors = rows("lost.csv")
        for r in table:
            if r["group"] == "phone":
                self.assertEqual(
                    sum(int(e["lost"]) for e in errors if e["ref"] == r["value"]),
                    int(r["hit_miss"]),
                )
        lost = {(r["ref"], r["out"]): r for r in errors}
        for r in rows("alternatives.csv"):
            e = lost[r["ref"], r["out"]]
            self.assertEqual((r["sites"], r["clips"]), (e["lost"], e["clips"]))
            self.assertLessEqual(int(r["admitted"]), int(r["unique"]))
            self.assertLessEqual(int(r["restored"]) + int(r["tie"]), int(r["sites"]))
            self.assertLessEqual(int(r["wins"]) + int(r["losses"]), int(r["clips"]))

    def test_ambiguous(self):
        from alternatives import unique
        from transitions import outcomes

        self.assertIsNone(unique(["m"], ["n", "n"], 0))
        self.assertIsNone(unique(["m", "m"], ["m"], 1))
        self.assertEqual(unique(["a", "m"], ["a", "n"], 1), 1)
        self.assertEqual(outcomes(["m", "m"], ["m"])[1].tolist(), [2, 2])
        self.assertEqual(outcomes(["m"], ["n", "n"])[2], ["n"])


if __name__ == "__main__":
    unittest.main()
