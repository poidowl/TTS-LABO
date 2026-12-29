"""Phone-counting tests without audio, training data or a pronunciation dictionary."""

import unittest

import numpy as np
from context10 import fit
from history11 import joined, select


class History(unittest.TestCase):
    def test_isolation(self):
        data = [
            "みどり",
            "みどり。",
            "あおい",
            "あかい",
            "あおし",
            "みどる",
            "みどろ",
            "あおず",
            "のぞく",
            "みじ",
            "abc",
            "みどれ",
        ]
        raw = [{"sentence": x, "up_votes": 2, "down_votes": 0} for x in data]
        raw[7]["down_votes"] = 1
        raw[8]["up_votes"] = 1
        seen = ({"みどり"}, {("a", "o", "i")})
        # One previously seen reading, two new homophones, two rejections
        # outside the alphabet, then a valid one.
        table = {
            "あおい": "aoi",
            "あかい": "aki",
            "あおし": "aki",
            "みどる": "xz",
            "みどろ": "a_",
            "みどれ": "mo",
        }
        out = list(
            select(raw, "_aoikm", seen, table.__getitem__, lambda s: s.rstrip("。"))
        )
        self.assertEqual(out, [tuple("aki"), tuple("mo")])
        self.assertEqual(seen, ({"みどり"}, {("a", "o", "i")}))

    def test_reset(self):
        original = [[("a", 0, 7), ("i", 7, 17)]]
        more = joined(original, [tuple("aoao"), tuple("oai")])
        self.assertEqual(len(original), 1)
        self.assertEqual(
            ["".join(s for s, _, _ in r) for r in more], ["ai", "_aoao_", "_oai_"]
        )
        labels = list("_aio")
        both = fit(more, labels, 6, 1)
        # Input rows are independent, never one stream with a bridge bigram.
        parts = [fit([r], labels, 6, 1) for r in more]
        bins = np.concatenate([np.repeat(a["keys"], a["count"]) for a in parts])
        np.testing.assert_array_equal(
            np.sort(bins), np.repeat(both["keys"], both["count"])
        )


if __name__ == "__main__":
    unittest.main()
