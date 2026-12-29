import unittest
from unittest.mock import patch

import bed13 as b
import numpy as np


class BedTests(unittest.TestCase):
    def test_constant_and_missing(self):
        self.assertFalse(b.select(b.evidence(None)))
        self.assertFalse(b.select(b.evidence(b.bg.analyse(np.zeros(22050)))))
        self.assertFalse(b.select(b.evidence({"floor": np.zeros(257)})))
        self.assertFalse(b.select(b.Bed(0.29, 0.90, 6)))
        self.assertFalse(b.select(b.Bed(0.5, 0.20, 6)))
        self.assertFalse(b.select(b.Bed(0.5, 0.9, 26)))

    def test_band_moves(self):
        for j in (0, 17, 34, 162, 248):

            def bed(row):
                return b.evidence({"st": row, "floor": row[:20].mean(0), "span": 15.0})

            power = np.ones((200, 257))
            self.assertFalse(b.select(bed(power)))
            power[:, j : j + 9] = 46.0
            self.assertTrue(b.select(bed(power)))
            self.assertEqual(bed(power), bed(8.0 * power))
            power[70:, j : j + 9] *= 10
            self.assertFalse(b.select(bed(power)))

    def test_rejected_or_retried(self):
        for k in ["retry", "tone", "low"]:
            x = np.zeros(32000)
            f = {} if k == "retry" else None
            with (
                patch.object(b.foreground8, "process", return_value=(f, k, "raw")),
                patch.object(b.bg, "analyse", side_effect=AssertionError),
            ):
                out = b.route({}, x)
            self.assertIsNone(out[-1])
            self.assertIs(out[0], f)

    def test_fallback(self):
        original = {"db": np.linspace(-25, 0, 30)}
        for k in ("R13", "fixed"):
            self.assertIs(b.revise(original, "raw", None, 300, k)[0], original)
        with patch.object(b, "adjusted", return_value={"db": np.ones(100)}):
            h, mode = b.revise(original, "raw", {}, 300, "R13")
            self.assertIs(h, original)
            self.assertEqual(mode, "raw")

    def test_shape_and_finite_values(self):
        x = np.random.default_rng(97).normal(0, 90, 16000)
        for tone in (260, 1150, 3200):
            y = x + 2000.0 * np.sin(tone * np.arange(len(x)) * np.pi / 8000)
            a = b.bg.analyse(y)
            q = b.adjusted(a, len(x))
            self.assertTrue(b.select(b.evidence(a)))
            for k, v in b.bg.measurements(y / 32768.0, 16000).items():
                self.assertEqual(v.shape, q[k].shape)
                self.assertTrue(np.isfinite(q[k]).all())

    def test_decoder_reuse(self):
        f = {"x": 1}
        with (
            patch.object(b.bg, "read_input", return_value=(f, np.ones(32000))),
            patch.object(b, "route", return_value=(f, "pass", "raw", None)),
            patch.object(
                b.listen12, "evaluate", return_value={"R10": ["a"], "R12": ["i", "i"]}
            ) as decoder,
        ):
            pred, _, _, changed = b.hear(None, None)
        self.assertFalse(changed)
        self.assertEqual(pred["R13"], ["i", "i"])
        self.assertEqual(pred["fixed"], pred["R12"])
        self.assertEqual(decoder.call_count, 1)


if __name__ == "__main__":
    unittest.main()
