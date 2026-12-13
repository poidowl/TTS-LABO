"""Independent controls for the measured and detrended cycle contrasts."""
import sys
import unittest
from pathlib import Path

import numpy as np

from cycle_probe import byte, check, contrasts, cycles, round_trip, tone

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
try:
    from analysis import encode
    from astra import decode
finally:
    sys.path.pop(0)


class CycleTest(unittest.TestCase):
    def test_exact_ramps_and_sign(self):
        q = np.arange(0., 256.)
        delta = q / 510.
        step = np.log1p(delta) - np.log1p(-delta)
        ramp = np.exp(step[:, None] * np.arange(4))
        for direction in (1, -1):
            a, d = contrasts(ramp[:, ::direction])
            np.testing.assert_allclose(a, q*direction, atol=1e-10)
            np.testing.assert_allclose(d, 0., atol=1e-10)
            np.testing.assert_array_equal(byte(a), q)
            np.testing.assert_array_equal(byte(d), 0)

    def test_quadratic_log_trend_and_alternation(self):
        x = np.arange(4)
        trend = np.exp(-1.3 + 0.24*x - 0.04*x*x)
        for target in (0., 1., 18., 39., 110., 255.):
            levels = 1 + target / 510. * np.array([1., -1., 1., -1.])
            observed, detail = contrasts(levels)
            self.assertAlmostEqual(observed, target)
            self.assertAlmostEqual(detail, target)
            self.assertAlmostEqual(contrasts(levels * trend)[1], target)

    def test_clipping_and_invalid_controls(self):
        np.testing.assert_array_equal(byte([-900., -18., 0., 512.]), [255, 18, 0, 255])
        for bad in ([1, 2, 3], [0, 1, 1, 1], [1, 1, np.inf, 1], [1, np.nan, 1, 1]):
            with self.assertRaises(ValueError):
                contrasts(bad)
        for bad in (-1, 29):
            with self.assertRaises(ValueError):
                tone("flat", bad)
        with self.assertRaises(ValueError):
            tone("other")

    def test_voiced_rows_only(self):
        self.assertEqual(cycles(np.zeros(720), [0, 0, 0]).shape, (0, 4))
        self.assertEqual(cycles(np.zeros(720), [200, 0, 200]).shape, (2, 4))
        with self.assertRaises(ValueError):
            cycles([0] * 239, [200])
        with self.assertRaises(ValueError):
            cycles([0] * 240, [-1])

    def test_actual_encoder(self):
        table = check(encode)
        for kind, sign, detail in (("flat", 0, 0), ("rise", 18, 0),
                                   ("fall", -18, 0), ("alternate", -18, 18)):
            row = table[kind]
            self.assertEqual(row["encoded"], [abs(sign)] * 12)
            self.assertEqual(row["signed"], [sign] * 12)
            self.assertEqual(row["detail"], [detail] * 12)

    def test_actual_reader(self):
        results = round_trip(encode, decode)
        for kind in ("rise", "fall"):
            r = results[kind]
            self.assertEqual(r["detail"], r["zero"])
            self.assertLess(r["detail"]["error"], r["original"]["error"])
        self.assertEqual(results["alternate"]["original"], results["alternate"]["detail"])
        self.assertGreater(results["alternate"]["original"]["error"], 10.)


if __name__ == "__main__":
    unittest.main()
