"""Regression checks for the bounded unvoiced timing experiment."""
import unittest

import numpy as np

from air_window import _balance, mark, redistribute


class AirWindow(unittest.TestCase):
    def setUp(self):
        self.air = np.random.default_rng(17).normal(0., .03, 12 * 240 + 13)
        self.rows = np.zeros((13, 52), dtype='u1')
        self.rows[:, 2] = np.arange(13) * 15
        self.rows[5, 1] = 40
        self.rows[5, 4] = 111

    def test_width_pitch_and_guard(self):
        before = self.rows.copy()
        tagged = mark(self.air, self.rows)
        np.testing.assert_array_equal(self.rows, before)
        self.assertEqual(tagged.nbytes, self.rows.nbytes)
        np.testing.assert_array_equal(tagged[[5, 12]], self.rows[[5, 12]])
        np.testing.assert_array_equal(np.delete(tagged, 4, 1), np.delete(before, 4, 1))
        y, mask = redistribute(self.air, tagged)
        np.testing.assert_array_equal(np.flatnonzero(mask), [2, 8, 9])
        outside = ~np.repeat(mask, 240)[:len(y)]
        boundary = np.isin(np.arange(len(y)) % 120, [0, 119])
        np.testing.assert_array_equal(y[outside | boundary], self.air[outside | boundary])
        self.assertFalse(np.array_equal(y, self.air))

    def test_interior_gain_and_conservation_before_recombination(self):
        rng = np.random.default_rng(37)
        bands = rng.normal(size=(2, 500, 2, 120))
        bands[:, :20, 0] = 0
        bands[:, 20:25] = 0
        targets = rng.integers(0, 16, (2, 500)) / 15
        changed = _balance(bands, targets)
        np.testing.assert_allclose((changed**2).sum(axis=(2, 3)),
                                   (bands**2).sum(axis=(2, 3)), rtol=1e-10)
        self.assertTrue((abs(changed) <= 2 * abs(bands) + 1e-12).all())
        np.testing.assert_array_equal(changed[..., [0, -1]], bands[..., [0, -1]])

    def test_opposite_directions_for_fixed_noise(self):
        code = self.rows.copy()
        code[:, 4] = 0xff
        a, use = redistribute(self.air, code)
        b, flipped = redistribute(self.air, code, reverse=True)
        np.testing.assert_array_equal(use, flipped)
        for x, first in [(a, True), (b, False)]:
            e = (x[:2880].reshape(-1, 2, 120)[use[:12]] ** 2).sum(axis=2)
            self.assertTrue(((e[:, 0] > e[:, 1]) == first).all())

    def test_partial_move_keeps_endpoints_and_input_at_zero(self):
        tagged = self.rows.copy()
        tagged[:, 4] = 0xff
        same, allowed = redistribute(self.air, tagged, strength=0.)
        np.testing.assert_array_equal(same, self.air)
        mid, use = redistribute(self.air, tagged, strength=.5)
        new, _ = redistribute(self.air, tagged)
        np.testing.assert_array_equal(allowed, use)
        self.assertLess(np.linalg.norm(mid - same), np.linalg.norm(new - same))
        self.assertGreater(np.linalg.norm(mid - same), 0.)
        protected = ~np.repeat(use, 240)[:len(mid)] | np.isin(np.arange(len(mid)) % 120, [0, 119])
        np.testing.assert_array_equal(mid[protected], self.air[protected])
        for bad in (-.01, 1.1, np.nan):
            with self.assertRaises(ValueError):
                redistribute(self.air, tagged, strength=bad)

    def test_quiet_partial_and_invalid_inputs(self):
        for n in (17, 300, 5 * 240, len(self.air)):
            x = self.air[:n] / 1000
            m = self.rows[:(n+239)//240]
            y, mask = redistribute(x, mark(x, m))
            self.assertFalse(mask.any())
            np.testing.assert_array_equal(x, y)
        for invalid in (self.air[:-240], self.air[:, None], self.air * np.nan):
            with self.assertRaises(ValueError):
                mark(invalid, self.rows)
        self.rows[0, 4] = 1
        with self.assertRaisesRegex(ValueError, 'already in use'):
            mark(self.air, self.rows)


if __name__ == '__main__':
    unittest.main()
