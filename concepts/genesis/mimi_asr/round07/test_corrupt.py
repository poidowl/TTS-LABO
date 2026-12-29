"""Sanity checks on stimulus generation and randomization only."""

import unittest

import numpy as np
from corrupt import BANDS, CONTROL, PER_CONTROL, assignments, controls, mix


class TestCorruption(unittest.TestCase):
    def test_balanced(self):
        a = assignments(256)
        self.assertEqual(a, assignments(256))
        self.assertNotEqual(a, assignments(256, 12))
        self.assertEqual({32}, {a.count(k) for k in BANDS})
        self.assertEqual(17, len(assignments(17)))

    def test_controls(self):
        a = list(controls())
        self.assertEqual(len(CONTROL) * PER_CONTROL, len(a))
        for kind, _, sr, x in a:
            self.assertEqual(3 * sr, len(x))
            self.assertEqual(x.dtype, np.int16)
            self.assertEqual(0 if kind == "silence" else 15000, int(abs(x).max()))

    def test_snr(self):
        for sr in [16000, 24000, 48000]:
            x = np.random.default_rng(8).integers(-6000, 6000, sr + 1, dtype=np.int16)
            copy = x.copy()
            for name in BANDS:
                y = mix(x, sr, name, 43)
                self.assertTrue(np.array_equal(y, mix(x, sr, name, 43)))
                self.assertTrue(np.array_equal(copy, x))
                self.assertEqual(y.shape, x.shape)
                ratio = np.linalg.norm(x.astype(float)) / np.linalg.norm(
                    y.astype(float) - x
                )
                self.assertAlmostEqual(20 * np.log10(ratio), 10, delta=0.02)
                self.assertLess(np.max(np.abs(y.astype(float))), 32767)
        with self.assertRaises(ValueError):
            mix(np.zeros(2000, dtype=np.int16), 16000, "fan", 9)


if __name__ == "__main__":
    unittest.main()
