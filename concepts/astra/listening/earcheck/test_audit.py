import json
import unittest
from pathlib import Path

import numpy as np
from audit import FEATURES, compare_scans, margins, measure, prefix_samples, profile, scan, verdict

HERE = Path(__file__).parent


class AuditTest(unittest.TestCase):
    def test_abstain(self):
        self.assertIsNone(measure(np.zeros(2400)))
        with self.assertRaises(ValueError):
            measure(np.full(2400, np.nan))
        with self.assertRaises(ValueError):
            measure(np.zeros(1199))

    def test_scale(self):
        t = np.arange(7200) / 24000
        x = (np.sin(2*np.pi*250*t) + .1*np.sin(2*np.pi*2500*t) +
             .02*np.sin(2*np.pi*5000*t)*(1+.4*np.sin(2*np.pi*31*t)))
        for a, b in zip(profile(x), profile(x*.5)):
            self.assertIsNotNone(a)
            for key in FEATURES:
                self.assertAlmostEqual(a[key], b[key], places=8)
        self.assertEqual(len(scan(x)), 3)

    def test_no_target(self):
        x = np.zeros(24000)
        self.assertEqual(compare_scans(x, x), dict(valid=0, centerRank=None, peakGap=None))
        with self.assertRaises(ValueError):
            compare_scans(x, x[:-1])

    def test_prefix_collision(self):
        a = np.arange(5200, dtype=np.int16)
        b = a.copy()
        b[4320:] *= -1
        self.assertEqual(prefix_samples(a, b), 4320)
        self.assertEqual(prefix_samples(a[:4320], b), 4320)
        self.assertEqual(profile(a[:4320]), profile(b[:4320]))
        b[0] += 1
        self.assertEqual(prefix_samples(a, b), 0)

    def test_reversals_and_abstentions(self):
        self.assertEqual(verdict([[1, 1, 1, 1, -1]]), 'COUNTEREXAMPLE')
        for x in (None, 0):
            self.assertEqual(verdict([[1, 1, x, 1, 1]]), 'INCONCLUSIVE')
        with self.assertRaises(ValueError):
            verdict([])
        with self.assertRaises(ValueError):
            verdict([[1, 1, 1, 1, float('nan')]])

    def test_strict_margin(self):
        def row(g, odd, v):
            return dict(set='s', group=g, odd=odd, scores=[dict.fromkeys(FEATURES,v)]*5)
        rows = [row(0, True, 9), row(0, True, 2), row(0, False, 3),
                row(0, False, 1), row(1, False, 20)]
        self.assertEqual(margins(rows)['s'], [dict.fromkeys(FEATURES, [-1]*5)])

    def test_archive(self):
        g = json.loads((HERE/'gaps.json').read_text())
        for name in FEATURES:
            self.assertEqual(verdict([r[name] for groups in g.values() for r in groups]),
                             'COUNTEREXAMPLE')
        self.assertEqual({k: len(v) for k,v in g.items()},
                         dict(pair=6, center=6, clip=2, edit=3, cross=2))
        self.assertEqual(sum(min(d['dip']) > 0 for d in g['center']), 6)
        self.assertEqual(sum(d['dip'][0] > 0 for d in g['edit']), 1)
        self.assertEqual(sum(d['high'][0] > 0 for d in g['pair']), 1)
        c = json.loads((HERE/'checks.json').read_text())
        self.assertEqual(min(c['prefix_samples']) - c['lead_samples'], 1937)
        self.assertGreater(c['onset_db'][0] - c['onset_db'][1], 15)
        self.assertEqual(sum(a['peakGap'] > 0 for a in c['controls']), 4)
        self.assertTrue(all(1 < a['centerRank'] <= a['valid'] for a in c['controls']))


if __name__ == '__main__':
    unittest.main()
