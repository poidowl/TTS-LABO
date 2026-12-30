"""Mechanism tests on constructed controls only. Does not use evaluation clips."""

import tempfile
import unittest
from pathlib import Path

import listen17 as ear
import mix16
import numpy as np
import scenes17 as sc
from scipy.io import wavfile


class CarrierCheck(unittest.TestCase):
    def test_controls(self):
        for i in range(8):
            raw = mix16.artificial("both", i, 122919)[1]
            a = ear.carrier(raw)
            self.assertIsNotNone(a)
            self.assertLess(a.residual_lag, 0.32)
            self.assertIsNone(ear.carrier(mix16.artificial("pulse", i, 122919)[1]))
            self.assertAlmostEqual(
                ear.carrier(raw * 0.5).residual_lag, a.residual_lag, places=6
            )

    def test_bypass(self):
        self.assertIsNone(ear.carrier(np.zeros(2 * sc.SR)))
        self.assertIsNone(ear.carrier(np.ones(sc.SR - 1)))
        with self.assertRaises(ValueError):
            ear.decode(None, None, ("R17", "R17"))
        with self.assertRaises(ValueError):
            ear.decode(None, None, ("unknown",))

    def test_gating(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "input.wav"
            wavfile.write(p, *mix16.artificial("both", 3, 122919))
            results, _, _ = ear.decode(None, p, ("R17", "check_only"))
            self.assertTrue(
                all(
                    not v.segments and v.guard == "no_residual_periodicity"
                    for v in results.values()
                )
            )
            wavfile.write(p, 16000, np.zeros(16000, dtype="<i2"))
            out, _, _ = ear.decode(None, p)
            self.assertTrue(all(not v.segments for v in out.values()))

    def test_mixture_alignment(self):
        t = np.arange(9500) / sc.SR
        voice = sum(np.sin(2 * np.pi * 192 * k * t) * 2000 / k for k in range(1, 13))
        checked = 0
        for i in range(10):
            y, (a, b) = sc.scene(voice, 800 + i)
            self.assertEqual(b - a, len(voice))
            self.assertEqual(len(y["bed"]), 5 * sc.SR)
            z = y["mixed10"].astype(float) - y["bed"]
            self.assertTrue(np.array_equal(z[:a], np.zeros(a)))
            self.assertTrue(np.array_equal(z[b:], np.zeros(len(z) - b)))
            self.assertLessEqual(np.max(abs(z - y["quiet"])), 1)
            candidate = ear.carrier(y["mixed10"])
            # No selected carrier also means no residual veto.
            if candidate is not None:
                checked += 1
                self.assertGreater(candidate.residual_lag, 0.32)
            with self.assertRaises(ValueError):
                sc.scene(voice * 0, 800 + i)

        self.assertGreater(checked, 0)


if __name__ == "__main__":
    unittest.main()
