import tempfile
import unittest
from pathlib import Path

import numpy as np

from example import example
from resonance import VOWELS, collect, describe, nuclei, profile, samples


class Resonance(unittest.TestCase):
    def test_example_and_constant_gain(self):
        with tempfile.TemporaryDirectory() as d:
            folder = Path(d) / 'fixture'
            example(folder)
            p = folder / 'base.koe'
            a = collect([(p, p, folder / 'events.tsv')])
            self.assertEqual(describe(a)['counts'], {'a': 1, 'e': 1})
            self.assertEqual(describe(a)['contrast_rms_db']['ae'], [0., 0.])
        m = np.arange(52, 104, dtype=np.uint8)[None, :]
        np.testing.assert_allclose(profile(m), profile(m + 16), atol=1e-10)
        x = m.copy()
        x[0, 21] += 10
        self.assertFalse(np.allclose(profile(x), profile(m)))

    def test_long_marks_and_invalid_pairs(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / 'events.tsv'
            p.write_text('0 .01 .04 Cv K a false true\n'
                         '.04 .04 .09 Long None a false false\n'
                         '.09 .10 .14 Cv S i true false\n')
            self.assertEqual(list(nuclei(p, .14)), [('a', .01, .09)])
            x = np.zeros((14, 52), np.uint8)
            x[:9, 1] = 40
            y = x.copy()
            y[:9, 18] = 26
            result = list(samples((3360, x), (3360, y), p))
            self.assertEqual(len(result), 1)
            self.assertFalse(np.allclose(*result[0][1]))
            for i, j in [(3, 0), (7, 2), (8, 32), (6, 40), (10, 19)]:
                other = y.copy()
                other[i, j] += 1
                with self.assertRaises(ValueError):
                    list(samples((3360, x), (3360, other), p))
            with self.assertRaises(ValueError):
                list(samples((3360, x), (3359, y), p))

    def test_separate_calibration(self):
        train = {v: np.full((1, 2, 15), i, float) for i, v in enumerate(VOWELS)}
        data = {k: v.copy() for k, v in train.items()}
        data['i'][0, 1, :] = .1
        self.assertEqual(describe(data, train)['nearest_centre_errors'], [0, 1])
        with self.assertRaises(ValueError):
            describe(data, {'a': train['a']})


if __name__ == '__main__':
    unittest.main()
