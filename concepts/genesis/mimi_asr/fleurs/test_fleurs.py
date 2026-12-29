"""Protocol failures must be visible even on a two-recording fixture."""

import copy
import unittest

import run_fleurs
import verify_fleurs
from score_fleurs import compare

SPLIT = {
    "clips": 2,
    "all": {"clips": 2, "phones": 6},
    "simple": {"clips": 1, "phones": 3},
    "other": {"clips": 1, "phones": 3},
}


def example(i):
    ref = {"phones": ["k", "a", "i"], "sha256": str(i), "kind": ("simple", "other")[i]}
    r = {
        "file": f"{i:04d}.wav",
        "input": str(i),
        "protocol": {},
        "guard": "pass",
        "mode": "raw",
        "pred": {"R10": ["k", "o", "i"], "R11": [], "R12": ["k", "a", "i"]},
    }
    return r, ref


def pairs():
    return [
        p for i in range(2) for p in compare(i, *example(i), {}, run_fleurs.METHODS)
    ]


class ProtocolTests(unittest.TestCase):
    def test_shards(self):
        for k in [1, 2, 3, 7]:
            self.assertEqual(
                sorted(i for a in range(k) for i in run_fleurs.ids(317, a, k)),
                list(range(317)),
            )
        for which, total in [(-1, 2), (1, 1), (0, 0), (0, 318)]:
            with self.assertRaises(ValueError):
                run_fleurs.ids(317, which, total)

    def test_missing_extra_changed(self):
        for k, v in [
            ("input", "1"),
            ("file", "0001.wav"),
            ("protocol", {"bad": 0}),
            ("pred", {}),
        ]:
            r, ref = example(0)
            r[k] = v
            with self.assertRaises(ValueError):
                list(compare(0, r, ref, {}, run_fleurs.METHODS))
        rows = pairs()
        for bad in [rows[:-1], rows + rows[:1], rows[::-1], rows[:3] * 2]:
            with self.assertRaises(ValueError):
                verify_fleurs.totals(bad, SPLIT)
        for field, value in [
            ("D", 1),
            ("D_vowel", 1),
            ("kind", "other"),
            ("guard", "low"),
            ("method", "R11"),
        ]:
            bad = copy.deepcopy(rows)
            bad[2][field] = value
            with self.assertRaises(ValueError):
                verify_fleurs.totals(bad, SPLIT)

    def test_counts_and_resampling(self):
        base, blank, new, other, *_ = verify_fleurs.totals(pairs(), SPLIT)
        self.assertEqual(base["a_o"], 2)
        self.assertEqual(blank["empty"], 2)
        self.assertEqual(blank["D"], 6)
        self.assertEqual(new["PER"], 0)
        self.assertEqual(new["wins"], 2)
        self.assertEqual(new["low_pp"], -33.333)
        self.assertEqual(other["high_pp"], -100)


if __name__ == "__main__":
    unittest.main()
