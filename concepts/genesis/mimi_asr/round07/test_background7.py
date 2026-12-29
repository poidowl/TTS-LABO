"""Check arithmetic, temporal coordinates and compatibility with frozen R3."""

import tempfile
import unittest
from pathlib import Path

import background7 as bg
import numpy as np
from features import features
from scipy.io.wavfile import write


class TestBackground(unittest.TestCase):
    def test_in_memory_matches_wav(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "test.wav"
            for sr in [16000, 24000, 44100, 48000]:
                samples = np.random.default_rng(0).integers(
                    -4000, 4000, sr + 7, dtype=np.int16
                )
                write(p, sr, samples)
                saved = p.read_bytes()
                ref = features(p)
                f, x = bg.read_input(p)
                self.assertEqual(len(x), 16000)
                for k, v in f.items():
                    np.testing.assert_array_equal(v, ref[k])
                self.assertEqual(p.read_bytes(), saved)

    def test_identity(self):
        rng = np.random.default_rng(8)
        for n in [1600, 16000, 57920]:
            x = rng.normal(size=n)
            np.testing.assert_allclose(bg.invert(bg.spectrum(x), n), x, atol=1e-12)

    def test_silence_and_short_inputs(self):
        self.assertEqual(bg.method(bg.analyse(np.zeros(16000))), "raw")
        self.assertIsNone(bg.veto(np.zeros((100, 32))))
        self.assertIsNone(bg.veto(np.ones((74, 32))))
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "short.wav"
            write(p, 16000, np.zeros(1599, dtype=np.int16))
            with self.assertRaises(ValueError):
                bg.read_input(p)

    def test_fixed_and_tracking(self):
        x = np.random.default_rng(98).normal(size=32000) * 2400.0
        x[9000:11000] *= 4
        z = bg.analyse(x)
        before = z["floor"].copy()
        for k in ["fixed", "tracking"]:
            y = bg.weight(z, len(x), k)
            self.assertEqual(y.shape, x.shape)
            self.assertTrue(np.isfinite(y).all())
            self.assertLess(abs(y).max(), 1.0)
            np.testing.assert_array_equal(before, z["floor"])
        with self.assertRaises(ValueError):
            bg.weight(z, len(x), "not a mode")


if __name__ == "__main__":
    unittest.main()
