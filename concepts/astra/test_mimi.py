import unittest

import numpy as np

from mimi import verify
from mimi_lab import relocated
from mimi_votes import summarize


class MIMI(unittest.TestCase):
    def test_context(self):
        x = np.zeros(24000)
        x[12000:] = np.random.default_rng(2).normal(0, .06, 12000)
        cases = list(relocated(x, 4))
        bursts = []
        for label, y, ms in cases:
            bursts.append((y-x)[ms*24:ms*24+480])
            for rule in verify(y, x)['rules'].values():
                hit = any(ms <= e['peak_ms'] < ms+20 for e in rule['events'])
                self.assertEqual(hit, label == 'quiet')
        np.testing.assert_allclose(*bursts, atol=1e-12)
        self.assertEqual(verify(x, x)['rules']['REF']['count'], 0)

    def test_missing(self):
        x = np.zeros(240)
        self.assertIsNone(verify(x)['clear_probability'])
        self.assertEqual(verify(x)['rules']['SOLO']['status'], 'NO_DATA')
        with self.assertRaises(ValueError):
            verify(x, x[:-1])

    def test_votes(self):
        key = [dict(hits=dict(REF=[15], SOLO=[]))]
        data = dict(version='MIMI-0.1', rows=[dict(**key[0], heard=True, clear='unsure', odd='yes')])
        result = summarize(data, key)
        self.assertIsNone(result['REF_REVIEW']['clear']['observed_rate'])
        self.assertEqual(result['SOLO_PASS']['odd']['observed_rate'], 1)
        with self.assertRaises(ValueError):
            summarize(data, [])


if __name__ == '__main__':
    unittest.main()
