"""Lock the factors in the held comparison, independent of training data."""

import unittest
from types import SimpleNamespace
from unittest.mock import patch

import listen12 as m
import numpy as np
from test_listen11 import Probe


class Plans(unittest.TestCase):
    def test_only_replace_component(self):
        other = np.array([2.0, -1.0, 3.0])
        old = np.array([4.0, 3.0, 8.0])
        new = np.array([7.0, 0.0, 4.0])
        bonus = np.array([1.0, -0.5, 2.0])
        cost = other + old / 10
        for value in [0.0, 0.3, 0.5, 1.0]:
            result = m.refine(cost, cost - bonus, old, new, value)
            np.testing.assert_allclose(result, other + new / 10 - bonus * value)
        for bad in (-0.01, 1.1, np.nan):
            with self.assertRaises(ValueError):
                m.refine(cost, cost, old, new, bad)

    def test_identical_first_pass(self):
        for rate, mode in [(1.0, "raw"), (1.08, "raw"), (0.96, "tracking")]:
            self.fixture(rate, mode)

    def fixture(self, rate, mode):
        r = SimpleNamespace(
            large=None,
            phone=None,
            calibration=None,
            windows={"window": 8.0, "without_rank": 3.0},
            variant={"split": 1.0, "plain": 2.0, "earlier": 3.0, "plain_earlier": 7.0},
            search={s: Probe() for s in ("long", "scaled")},
        )
        base = SimpleNamespace(cost=np.array([4.0]), aux=np.array([6.0]))
        steps = (np.array([2.0]), np.array([4.0]), None, (None, None, None), [])
        with (
            patch.object(m, "original", return_value=base),
            patch.object(m.warp9, "choose", return_value=rate),
            patch.object(m.warp9, "remap", return_value={}),
            patch.object(m, "difference", return_value=0.8),
            patch.object(m, "first_path", return_value=steps) as first,
            patch.object(m.frames12, "coords", return_value=1) as projection,
            patch.object(m.context12, "evidence", side_effect=lambda z, v: v) as calc,
            patch.object(m.listen11.window11, "channels", return_value=1),
            patch.object(m.listen11.window11, "evaluate", side_effect=lambda z, v: v),
        ):
            out = m.evaluate(r, {}, list(m.PLANS), False, mode)
            self.assertEqual(out, {a: ["a"] for a in m.PLANS})
            self.assertEqual(first.call_count, 1)
            self.assertEqual(projection.call_count, 1)
            self.assertEqual(calc.call_count, 4)
            shift = 0 if rate == 1.0 else 0.8 * (1.45 if mode == "raw" else 1.0)
            v = 4.0 + shift
            prev = 6.0 + 10.0 * shift
            self.assertEqual(r.search["long"].calls[0][0], 2.0)
            # Actual costs are read in plan order. Every new model uses the
            # same graph and starts, and only the first two use the old half.
            calls = r.search["scaled"].calls
            exp = [0.5 * (v + 2.0) + 0.05 * (w - prev) for w in (8.0, 3.0)]
            for support, w in [
                (0.5, 1),
                (0, 1),
                (0.3, 7),
                (0.3, 2),
                (0.3, 3),
                (0.3, 1),
            ]:
                exp.append(v + support * (2.0 - v) + 0.1 * (w - prev))
            np.testing.assert_allclose([x[0].item() for x in calls], exp)
            for _, args, beam, cutoff in calls:
                self.assertIs(args[-2], steps[-1])
                self.assertIs(args[2], steps[3])
                self.assertEqual((args[-1], beam, cutoff), (0.25, 48, 0.0004))

    def test_rejected(self):
        with self.assertRaises(ValueError):
            m.evaluate(None, None, [])
        with self.assertRaises(ValueError):
            m.evaluate(None, None, ["missing"])
        with (
            patch.object(m.background7, "read_input", return_value=(None, None)),
            patch.object(m.foreground8, "process", return_value=(None, "low", "raw")),
        ):
            self.assertEqual(
                m.Reader12.hear(None, "test", list(m.PLANS)),
                ({k: [] for k in m.PLANS}, "low", "raw"),
            )


if __name__ == "__main__":
    unittest.main()
