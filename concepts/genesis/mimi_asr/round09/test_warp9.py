"""Test the frequency mapping and calibration, not speech recognition."""

import unittest
from unittest.mock import patch

import numpy as np
import warp9 as w
from mimi_phones.dsp import ERB_CENTERS_HZ


class WarpTests(unittest.TestCase):
    def setUp(self):
        rng = np.random.default_rng(319)
        self.f = {
            "level": np.zeros(44),
            "shape": rng.normal(size=(44, 24)),
            "mel": rng.uniform(0, 1, (44, 32)),
            "time": np.arange(44),
        }
        self.cal = {
            "reference": np.zeros((len(w.RATES), 2)),
            "rates": np.array(w.RATES),
        }

    def test_piecewise_frequency_axis(self):
        hz = np.linspace(0, 8000, 161)
        for rate in w.RATES:
            p = w.sites(hz, rate)
            self.assertEqual(p[-1], 8000)
            self.assertTrue(np.all(np.diff(p) > 0))
            np.testing.assert_allclose(p[hz <= 4500], hz[hz <= 4500] * rate)
            for x, m in zip((w.MEL_HZ, ERB_CENTERS_HZ), w.maps(rate), strict=True):
                np.testing.assert_allclose(x @ m, w.sites(x, rate).clip(x[0], x[-1]))
                np.testing.assert_allclose(m.sum(axis=0), 1.0)
                self.assertFalse(m.flags.writeable)
        for bad in (0, 0.5, 2.0, np.nan):
            with self.assertRaises(ValueError):
                w.sites(hz, bad)

    def test_no_time_shift_or_mutation(self):
        original = {k: v.copy() for k, v in self.f.items()}
        self.assertIs(w.remap(self.f, 1.0), self.f)
        for rate in (0.88, 1.12):
            out = w.remap(self.f, rate)
            np.testing.assert_array_equal(out["time"], original["time"])
            self.assertEqual(out["mel"].shape, (44, 32))
            self.assertAlmostEqual(out["mel"].mean(), 1.0)
            self.assertGreaterEqual(out["mel"].min(), 0.0)
            np.testing.assert_allclose(out["shape"].mean(1), 0.0, atol=1e-14)
            for k in self.f:
                np.testing.assert_array_equal(self.f[k], original[k])
        peak = np.eye(1, 32, 14).repeat(44, axis=0)
        self.assertLess(w.remap({**self.f, "mel": peak}, 1.12)["mel"][0].argmax(), 14)
        self.assertGreater(
            w.remap({**self.f, "mel": peak}, 0.88)["mel"][0].argmax(), 14
        )

    def test_insufficient_audio_and_neutral_profile(self):
        rng = np.random.default_rng(721)
        f = {**self.f, "level": np.full(w.MIN_ACTIVE - 1, -2.0)}
        self.assertEqual(w.choose(f, {}, {}, self.cal), 1.0)
        base = rng.normal(size=self.cal["reference"].shape)
        with patch.object(w, "profile", return_value=base):
            self.assertEqual(
                w.choose(self.f, {}, {}, {**self.cal, "reference": base}), 1.0
            )
        for i, rate in enumerate(w.RATES):
            obs = base.copy()
            obs[i, 0] += 1.0
            self.assertEqual(w.RATES[w.contrasts(obs, base).argmax()], rate)
        with self.assertRaises(ValueError):
            w.contrasts(base[:-1], base)
        with self.assertRaises(ValueError):
            w.contrasts(base * np.nan, base)
        with self.assertRaises(ValueError):
            w.choose(f, {}, {}, {**self.cal, "rates": np.array(w.RATES[::-1])})


if __name__ == "__main__":
    unittest.main()
