import unittest

import numpy as np

from peaks import compare, peaks


class TreblePeaks(unittest.TestCase):
    def setUp(self):
        self.t = np.arange(9600) / 24000.
        self.core = .15 * np.sin(2 * np.pi * 320 * self.t)
        self.high = .06 * np.cos(2 * np.pi * 5200 * self.t)

    def test_new_burst_and_reverse(self):
        hit = self.core + self.high * np.exp(-.5 * ((self.t - .2) / .003) ** 2)
        result = compare(self.core, hit)
        self.assertEqual((result['before'], result['after']), (0, 1))
        self.assertEqual(result['added'][0]['ms'], 200)
        self.assertEqual(compare(hit, self.core)['missing_ms'], [200])
        self.assertEqual(compare(hit, hit * .5)['added'], [])

    def test_same_peak_with_lower_flanks(self):
        envelope = np.clip((.018 - np.abs(self.t - .2)) / .008, 0., 1.)
        a = self.core + self.high
        b = self.core + self.high * (.1 + .9 * envelope)
        flag, = compare(a, b)['added']
        self.assertLess(abs(flag['peak_change_db']), .05)
        self.assertLess(flag['flank_change_db'], -16.)

    def test_silence_and_invalid_input(self):
        self.assertEqual(len(peaks(np.zeros(1680))[1]), 0)
        for bad in (np.zeros(1679), np.zeros((2400, 2)), np.full(2000, np.nan)):
            with self.assertRaises(ValueError):
                peaks(bad)
        with self.assertRaises(ValueError):
            compare(self.core, self.core[1:])


if __name__ == '__main__':
    unittest.main()
