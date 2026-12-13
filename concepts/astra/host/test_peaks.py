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

    def test_trace_keeps_compact_report_and_exposes_both_directions(self):
        hit = self.core + self.high * np.exp(-.5 * ((self.t - .2) / .003) ** 2)
        compact = compare(self.core, hit)
        full = compare(self.core, hit, trace=True)
        change, = full.pop('trace')
        self.assertEqual(full, compact)
        self.assertEqual((change['kind'], change['ms']), ('added', 200))
        self.assertFalse(change['same_window'])
        self.assertGreater(change['window_delta_db'], 1.)
        self.assertGreater(change['after']['level_margin_db'], 0.)
        reverse, = compare(hit, self.core, trace=True)['trace']
        self.assertEqual(reverse['kind'], 'lost')
        self.assertEqual(reverse['before'], change['after'])
        self.assertEqual(reverse['after'], change['before'])

    def test_trace_of_a_threshold_crossing_without_a_new_waveform_at_centre(self):
        flat = np.clip((.015 - np.abs(self.t - .2)) / .005, 0., 1.)

        def signal(db):
            return self.core + self.high * 10 ** ((flat - 1.) * db / 20.)

        a, b = signal(11.997), signal(12.003)
        flag, = compare(a, b, trace=True)['trace']
        self.assertEqual((flag['kind'], flag['ms']), ('added', 200))
        self.assertTrue(flag['same_window'])
        self.assertEqual(flag['window_delta_db'], 0.)
        self.assertLess(flag['before']['prominence_margin_db'], 0.)
        self.assertGreater(flag['after']['prominence_margin_db'], 0.)
        self.assertTrue(flag['before']['local_max'])
        self.assertTrue(flag['after']['local_max'])

    def test_silence_and_invalid_input(self):
        self.assertEqual(len(peaks(np.zeros(1680))[1]), 0)
        for bad in (np.zeros(1679), np.zeros((2400, 2)), np.full(2000, np.nan)):
            with self.assertRaises(ValueError):
                peaks(bad)
        with self.assertRaises(ValueError):
            compare(self.core, self.core[1:])


if __name__ == '__main__':
    unittest.main()
