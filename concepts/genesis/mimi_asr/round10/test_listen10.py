"""Prove new plans reuse the same acoustic input and honor ablations."""

import unittest
from types import SimpleNamespace
from unittest.mock import patch

import listen10 as m
import numpy as np


class Routes(unittest.TestCase):
    def test_equivalence(self):
        class Probe:
            def __init__(self, symbol):
                self.s = symbol

            def decode(self, *args, beam, cutoff):
                self.charge = args[-1]
                return [*args[-2], (self.s, 3, 6)], None

        a, b = Probe("long"), Probe("short")
        reader = SimpleNamespace(
            search={"short": b, "long": a}, large=None, phone=None, calibration=None
        )
        inputs = []

        def path(base, frames):
            inputs.append(round(float(frames[0]), 3))
            return (frames, None, None, None, [("_", 0, 1), ("a", 1, 3)])

        with (
            patch.object(m, "original", return_value=SimpleNamespace(cost=np.ones(1))),
            patch.object(m, "first_path", side_effect=path),
            patch.object(m.warp9, "choose", return_value=1.08) as choose,
            patch.object(m, "difference", return_value=1.0),
        ):
            out = m.evaluate(reader, None, m.PLANS)
            self.assertEqual(inputs, [1.0, 2.45])
            self.assertEqual(choose.call_count, 1)
            self.assertEqual(out["R9"], ["a"])
            self.assertEqual(out["short_charge"], ["a", "short"])
            self.assertEqual(out["R10"], ["a", "long"])
            self.assertEqual(a.charge, 0.25)
            inputs.clear()
            m.evaluate(reader, None, ["R10"], mode="fixed")
            self.assertEqual(inputs, [2.0])
            inputs.clear()
            choose.return_value = 1.0
            for mode in ("raw", "tracking"):
                trace = m.evaluate(reader, None, m.PLANS, True, mode)
                self.assertEqual(trace["R8"], trace["R9"])
                self.assertEqual(trace["no_warp"], trace["R10"])
                self.assertEqual(trace["R10"][0], ("_", 0, 1))
            self.assertEqual(inputs, [1.0, 1.0])
            with self.assertRaises(ValueError):
                m.evaluate(reader, None, ["invalid"])

    def test_reject(self):
        obj = m.Reader10.__new__(m.Reader10)
        with (
            patch.object(m.background7, "read_input", return_value=(None, None)),
            patch.object(m.foreground8, "process", return_value=(None, "low", "raw")),
        ):
            answers, guard, mode = obj.hear(None, m.PLANS)
            self.assertEqual((guard, mode), ("low", "raw"))
            self.assertEqual(answers, {k: [] for k in m.PLANS})
            with self.assertRaises(ValueError):
                obj.hear(None, [])


if __name__ == "__main__":
    unittest.main()
