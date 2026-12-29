"""Check path sharing, score direction and zero-activity fallback."""

import unittest
from types import SimpleNamespace
from unittest.mock import patch

import listen9 as m
import numpy as np


class TestRouting(unittest.TestCase):
    def test_choices(self):
        for mode, name in [("raw", "strong"), ("fixed", "unit"), ("tracking", "unit")]:
            self.assertEqual(m.resolve("R9", mode), name)
        with self.assertRaises(ValueError):
            m.resolve("R9", "oops")

    def test_decisions(self):
        reader = SimpleNamespace(large=None, phone=None, calibration=None)
        base = SimpleNamespace(cost=np.ones(1))

        def diff(reader, f, base, factor):
            return factor - 1

        def run(base, c, support, charge, trace):
            return round(c[0], 6), support, charge

        with (
            patch.object(m, "original", return_value=base),
            patch.object(m.warp9, "choose", return_value=1.12) as choose,
            patch.object(m, "difference", side_effect=diff) as call,
            patch.object(m, "read_scores", side_effect=run) as decode,
        ):
            a = m.evaluate(reader, {}, m.PLANS)
            self.assertEqual(a["R9"], (1.174, True, 1.6))
            self.assertEqual(a["unit"], (1.12, True, 1.6))
            self.assertEqual(a["reverse"], (0.88, True, 1.6))
            self.assertEqual(a["R8"], (1.0, True, 1.6))
            self.assertEqual(call.call_count, 2)
            self.assertEqual(decode.call_count, 7)
            self.assertEqual(choose.call_count, 1)
            b = m.evaluate(reader, {}, m.PLANS, mode="fixed")
            self.assertEqual(b["R9"], a["unit"])
            for k in m.PLANS:
                self.assertEqual(m.evaluate(reader, {}, [k])[k], a[k])
            choose.return_value = 1.0
            c = m.evaluate(reader, {}, m.PLANS)
            for k in ["unit", "strong", "reverse", "R9"]:
                self.assertEqual(c[k], c["R8"])
            self.assertEqual(c["warp_only"], c["unadjusted"])
            np.testing.assert_array_equal(base.cost, [1.0])

    def test_skip(self):
        empty = m.Reader9.__new__(m.Reader9)
        with (
            patch.object(m.background7, "read_input", return_value=({}, [])),
            patch.object(m.foreground8, "process", return_value=(None, "tone", "raw")),
            patch.object(m, "original", side_effect=AssertionError),
        ):
            self.assertEqual(
                empty.hear(None, ("R9", "R8")), ({"R9": [], "R8": []}, "tone", "raw")
            )
            with self.assertRaises(ValueError):
                empty.hear(None, ())
            with self.assertRaises(ValueError):
                empty.hear(None, ("unknown",))


if __name__ == "__main__":
    unittest.main()
