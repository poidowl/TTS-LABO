"""Timing controls use no speech or external files."""
import unittest
import subprocess
import sys
from pathlib import Path

import numpy as np

import band_order as order


class BandOrder(unittest.TestCase):
    def test_imports_leave_the_callers_search_path_alone(self):
        for name in ('band_order', 'air_window'):
            code = ('import sys; before = list(sys.path); '
                    f'import {name}; assert sys.path == before')
            subprocess.run([sys.executable, '-B', '-c', code],
                           cwd=Path(__file__).resolve().parent, check=True)

    def test_locked_envelope_and_opposite_bands(self):
        for i in range(32):
            x, y = order.pair(i)
            np.testing.assert_array_equal(abs(x), abs(y))
            self.assertFalse(np.array_equal(x, y))
            a, b = order.shares(x), order.shares(y)
            np.testing.assert_allclose(a + b, 1.)
            self.assertGreater(a[0] - a[1], .6)

    def test_shared_code_must_work_for_both_bands(self):
        targets = np.array([[1., 0.], [0., 1.]])
        candidates = [[1., 1.], [0., 0.], [.5, .5]]
        np.testing.assert_allclose(order.best_error(candidates, targets), [.5, .5])
        np.testing.assert_allclose(order.best_error(targets, targets), [0., 0.])

    def test_only_the_timing_byte_is_reassigned(self):
        fake = bytes(16 + 52)
        for code in range(256):
            ratios = np.array([code >> 4, code & 15]) / 15
            row = order.repack(fake, ratios)
            self.assertEqual(row, bytes(2) + bytes([code]) + bytes(49))
        with self.assertRaises(ValueError):
            order.repack(bytes(16) + b'\x01' + bytes(51), [.5, .5])

        for bad in ([1.01, 0.], [np.nan, .2], [0.], [0., -.01]):
            with self.assertRaises(ValueError):
                order.repack(fake, bad)

    def test_one_pair_end_to_end(self):
        result = order.run(1)
        self.assertEqual(result['targets'], 2)
        self.assertEqual({k: v['within_20pp'] for k, v in result['results'].items()},
                         dict(repacked_shared_best=0, repacked_aligned=2, repacked_reversed=0,
                              koe1_best=0, h24_best=0, e24_aligned=2, e24_reversed=0))


if __name__ == '__main__':
    unittest.main()
