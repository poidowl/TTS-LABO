"""Low-amplitude mixtures should reach the same target without dropping a clip."""

import tempfile
import unittest
from pathlib import Path

import numpy as np
from corrupt import realization
from pcm7 import precise
from scipy.io.wavfile import write


class TestRetry(unittest.TestCase):
    def test_same_realization(self):
        rng = np.random.default_rng(19)
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "quiet.wav"
            x = rng.integers(-6, 7, 16000, dtype=np.int16)
            write(p, 16000, x)
            with self.assertRaisesRegex(ValueError, "target SNR"):
                realization(p, "white", 3)
            sr, y = precise(p, "white", 3)
            self.assertEqual(sr, 16000)
            residual = np.linalg.norm(y.astype(float) / 128 - x)
            self.assertAlmostEqual(
                20 * np.log10(np.linalg.norm(x.astype(float)) / residual),
                10,
                delta=0.02,
            )
            write(p, 16000, x * 128)
            np.testing.assert_array_equal(y, realization(p, "white", 3)[1])
            np.testing.assert_array_equal(y, precise(p, "white", 3)[1])

    def test_other_errors_propagate(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "silence.wav"
            write(p, 16000, np.zeros(16000, dtype=np.int16))
            with self.assertRaisesRegex(ValueError, "silence"):
                precise(p, "fan", 2)


if __name__ == "__main__":
    unittest.main()
