"""Run from round16 with PYTHONPATH as in README. No weights needed."""

import tempfile
import unittest
from pathlib import Path

import decode16
import mix16
import numpy as np
import voice16 as v
from scipy.io import wavfile


class EvidenceTest(unittest.TestCase):
    def test_modes(self):
        def abstain(db=-10.0, lag=0.2, ratio=1.0, mode="R16"):
            return v.abstain(v.Evidence(db, lag, 0.1, 0.1, ratio), mode)

        self.assertTrue(abstain())
        self.assertFalse(abstain(mode="R13"))
        self.assertFalse(abstain(db=-48.0))
        self.assertTrue(abstain(db=-48.0, mode="joint"))
        self.assertFalse(abstain(lag=0.60))
        self.assertFalse(abstain(lag=0.50, mode="lag"))
        self.assertTrue(abstain(lag=0.50))
        self.assertFalse(abstain(lag=0.50, ratio=1.8))
        self.assertTrue(abstain(lag=0.3, ratio=1.7))
        with self.assertRaises(ValueError):
            abstain(mode="bad")

    def test_samples(self):
        for x in ([], [0, np.nan], np.zeros((8, 2)), np.zeros(v.SR * 30 + 1)):
            with self.assertRaises(ValueError):
                v.measure(x)
        self.assertIsNone(v.measure(np.ones(v.SR - 1)))
        self.assertFalse(v.abstain(None))
        for level in (0.0, 50.0, 4000.0):
            e = v.measure(np.full(v.SR, level))
            self.assertTrue(np.isfinite(e.support))
            self.assertEqual(e.lag, 0.0)
        e = v.measure(np.random.default_rng(328).normal(size=v.SR) * 400)
        self.assertTrue(v.abstain(e))

    def test_no_speech_return(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "noise.wav"
            wave = np.random.default_rng(46).normal(size=v.SR * 2) * 2000
            wavfile.write(path, v.SR, wave.astype("<i2"))
            result = decode16.decode(None, path)
            self.assertEqual(result[:4], ([], "no_speech_evidence", "raw", False))
            self.assertTrue(v.abstain(result[-1]))

    def test_controls(self):
        for i in range(8):
            tone, pulse, together = (
                mix16.artificial(k, i, 122919)[1].astype(int)
                for k in ("tone", "pulse", "both")
            )
            self.assertLessEqual(abs(tone + pulse - together).max(), 1)
            self.assertTrue((pulse[: v.SR] == 0).all())
            self.assertFalse((tone[: v.SR] == 0).all())

    def test_mix_and_cycle(self):
        x = np.full(60000, 750, dtype=np.int16)
        bed = np.random.default_rng(223).normal(size=509)
        y = mix16.combine(x, bed, 300, 10)
        self.assertEqual(y.dtype, x.dtype)
        snr = 20 * np.log10(
            np.linalg.norm(x.astype(float)) / np.linalg.norm(y.astype(float) - x)
        )
        self.assertAlmostEqual(snr, 10, delta=0.02)
        np.testing.assert_array_equal(y[:509], y[509:1018])
        with self.assertRaises(ValueError):
            mix16.combine(x, bed * 0, 3, 10)


if __name__ == "__main__":
    unittest.main()
