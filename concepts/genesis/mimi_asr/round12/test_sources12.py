"""Behavioral tests for training selection. No CV, dictionary or user files."""

import unittest

from history11 import select
from sources12 import balance, distinct


class Inventory(unittest.TestCase):
    def test_same_readings_and_row_identity(self):
        data = [
            "あおい",
            "あおい。",
            "みどり",
            "みどる",
            "あかい",
            "あかし",
            "みどろ",
            "おかし",
            "abcdef",
            "あかき",
            "きいろ",
        ]
        rows = [
            {
                "path": str(i),
                "client_id": "c" + str(i % 3),
                "sentence": s,
                "up_votes": 2,
                "down_votes": int(s == "あかき"),
            }
            for i, s in enumerate(data)
        ]
        seen = ({"あおい"}, {tuple("mmi")})
        table = dict(
            zip(
                data,
                [
                    "aoi",
                    "ao",
                    "mi",
                    "mmi",
                    "aki",
                    "aki",
                    "xz",
                    "a_",
                    "bad",
                    "ok",
                    "kro",
                ],
                strict=True,
            )
        )
        common = ("_aoikmr", seen, table.__getitem__, lambda x: x.rstrip("。"))
        expected = list(select(rows, *common))
        chosen = list(distinct(iter(rows), *common))
        self.assertEqual([row[-1] for row in chosen], expected)
        self.assertEqual(
            [row[:2] for row in chosen], [("2", "c2"), ("4", "c1"), ("10", "c1")]
        )
        self.assertEqual(seen, ({"あおい"}, {tuple("mmi")}))

    def test_cap_and_order(self):
        pool = [(str(i), c, ("a",)) for i, c in enumerate("bcbabcc")]
        self.assertEqual(balance(pool, str, 2), [3, 0, 1, 2, 5])
        self.assertEqual(balance(pool, lambda _: 0, 2), [0, 1, 3, 2, 5])
        self.assertEqual(balance(pool, str, 1), [3, 0, 1])
        self.assertEqual(balance([], str), [])
        for bad in (0, -1, True, 1.2):
            with self.assertRaises(ValueError):
                balance(pool, str, bad)
        with self.assertRaises(ValueError):
            balance([("a", "", ("a",))], str, 3)


if __name__ == "__main__":
    unittest.main()
