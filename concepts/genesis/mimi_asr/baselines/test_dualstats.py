"""Control that a changed reference can reverse a paired decision."""

import unittest

from dualstats import METHODS, verify


def panel():
    for i in range(128):
        for method in METHODS:
            # Hypotheses are the different single phones of the two readings.
            match = method in ("R13", "R16")
            yield {
                "clip": i,
                "method": method,
                "label": 1,
                "script": 1,
                "between": 1,
                "phones": 1,
                "label_positions": 1,
                "label_ambiguous": 0,
                "label_hit": int(match),
                "label_tie": 0,
                "script_positions": 1,
                "script_ambiguous": 0,
                "script_hit": int(not match),
                "script_tie": 0,
                "label_S": int(not match),
                "script_S": int(match),
                "label_I": 0,
                "script_I": 0,
                "label_D": 0,
                "script_D": 0,
            }


class TestDual(unittest.TestCase):
    def test_same_prediction_reversed(self):
        rows = verify(panel())
        a, b = rows[0], rows[2]
        self.assertEqual(a["near_label"], 128)
        self.assertEqual(b["label_R13_wins"], 128)
        self.assertEqual(b["script_R13_wins"], 0)
        self.assertEqual(b["strict_flip"], 128)
        self.assertEqual(rows[1]["changed_verdict"], 0)

    def test_inconsistent(self):
        for k, bad in (
            ("phones", 2),
            ("between", 0),
            ("label_S", 2),
            ("label_D", -1),
            ("clip", 3),
            ("label", 0),
        ):
            rows = list(panel())
            rows[0][k] = bad
            with self.assertRaises(ValueError):
                verify(rows)
        with self.assertRaises(ValueError):
            verify(list(panel())[1:])


if __name__ == "__main__":
    unittest.main()
