"""Controls for old paths, acoustic overrides, support strength and history."""

import unittest
from types import SimpleNamespace
from unittest.mock import patch

import listen11 as m
import numpy as np


class Probe:
    def __init__(self):
        self.calls = []

    def decode(self, v, *args, beam, cutoff):
        self.calls.append((v.copy(), args, beam, cutoff))
        return [("_", 0, 2), ("a", 2, 5)], None


class Plans(unittest.TestCase):
    def test_support(self):
        raw = np.array([-2.0, 1.0, 4.0])
        supported = np.array([-4.0, 3.0, 6.0])
        np.testing.assert_array_equal(m.final_cost(raw, supported, 1.0), supported)
        np.testing.assert_array_equal(
            m.final_cost(raw, supported, 0.5), [-3.0, 2.0, 5.0]
        )
        with self.assertRaises(ValueError):
            m.final_cost(raw, supported, 0.0)

    def test_one_pass(self):
        for rate, mode in [(1.0, "raw"), (1.08, "tracking"), (1.04, "raw")]:
            with self.subTest(rate=rate, mode=mode):
                self.run_fixture(rate, mode)

    def run_fixture(self, rate, mode):
        r = SimpleNamespace(
            large=None,
            phone=None,
            calibration=None,
            windows={"window": 6.0, "without_rank": 2.0},
            search={s: Probe() for s in ("long", "extended", "scaled")},
        )
        base = SimpleNamespace(cost=np.array([4.0]), aux=np.array([8.0]))
        args = (np.array([3.0]), np.array([8.0]), 1, 2, [])
        with (
            patch.object(m, "original", return_value=base),
            patch.object(m.warp9, "choose", return_value=rate),
            patch.object(m.warp9, "remap", return_value={}),
            patch.object(m, "difference", return_value=0.1) as diff,
            patch.object(m, "first_path", return_value=args) as first,
            patch.object(m.window11, "channels", return_value=0) as feature,
            patch.object(
                m.window11, "evaluate", side_effect=lambda x, model: model
            ) as window,
        ):
            result = m.evaluate(r, {}, tuple(m.PLANS), False, mode)
            self.assertTrue(all(seq == ["a"] for seq in result.values()))
            self.assertEqual(len(result), len(m.PLANS))
            self.assertEqual(first.call_count, 1)
            self.assertEqual(diff.call_count, int(rate != 1.0))
            self.assertEqual(feature.call_count, 2)
            self.assertEqual(window.call_count, 2)
            self.assertEqual(
                [c.args[-1] for c in feature.call_args_list], [True, False]
            )
            w = 0 if rate == 1.0 else 1.45 if mode == "raw" else 1.0
            supported = 3.0
            raw = 4.0 + 0.1 * w
            half = (raw + supported) / 2
            delta = 0.05 * (6.0 - 8.0 - w)
            control = 0.05 * (2.0 - 8.0 - w)
            want = {
                "long": [supported, half + delta],
                "extended": [supported],
                "scaled": [
                    supported,
                    half,
                    supported + delta,
                    half + control,
                    half + delta,
                ],
            }
            for key, values in want.items():
                calls = r.search[key].calls
                np.testing.assert_allclose([s[0].item() for s in calls], values)
                for _, z, b, c in calls:
                    self.assertIs(z[0], args[1])
                    self.assertIs(z[-2], args[-1])
                    self.assertEqual((z[-1], b, c), (0.25, 48, 0.0004))
            r.search = {s: Probe() for s in r.search}
            window.reset_mock()
            trace = m.evaluate(r, {}, ["R10"], True, mode)
            self.assertEqual(trace["R10"][0], ("_", 0, 2))
            window.assert_not_called()

    def test_reject(self):
        with self.assertRaises(ValueError):
            m.evaluate(None, None, [])
        with self.assertRaises(ValueError):
            m.evaluate(None, None, ["foo"])
        with self.assertRaises(ValueError):
            m.evaluate(None, None, ["R11"], mode="oracle")
        with (
            patch.object(m.background7, "read_input", return_value=(None, None)),
            patch.object(m.foreground8, "process", return_value=(None, "low", "raw")),
        ):
            self.assertEqual(
                m.Reader11.hear(None, "no-file", ["R10", "R11"]),
                ({"R10": [], "R11": []}, "low", "raw"),
            )


if __name__ == "__main__":
    unittest.main()
