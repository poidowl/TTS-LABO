import tempfile
import unittest
from pathlib import Path

import numpy as np

from example import example
from prosody import compare, curves, describe, intervals


class Contours(unittest.TestCase):
    def test_single_clause_has_no_shared_shape_estimate(self):
        with tempfile.TemporaryDirectory() as d:
            folder = Path(d) / 'test'
            example(folder)
            p = folder / 'base.koe'
            r = compare([(p, p, folder / 'events.tsv')])
            self.assertIsNone(r['before']['common_share'])
            self.assertEqual(r['before'], r['after'])

    def test_flat_opposing_and_equal_contours(self):
        slope = np.linspace(-4., 4., 41)
        self.assertIsNone(describe(np.zeros((2, 41)))['common_share'])
        out = describe(np.stack([slope, -slope]))
        self.assertEqual(out['common_share'], 0.)
        self.assertEqual(out['falling_tails'], 1)
        self.assertAlmostEqual(describe(np.stack([slope, slope]))['common_share'], 1.)

    def test_rejects_incompatible_scores(self):
        x = np.full((30, 52), 40, dtype=np.uint8)
        for k in (2, 3, 32, 39, 40, 51):
            y = x.copy()
            y[3, k] += 1
            with self.assertRaises(ValueError):
                list(curves((7200, x), (7200, y), [(0., .3)]))
        self.assertEqual(len(list(curves((7200, x), (7200, x), [(0., .08)]))), 0)

    def test_explicit_pause_splits_clauses(self):
        with tempfile.TemporaryDirectory() as d:
            events = Path(d) / 'moras.tsv'
            events.write_text("0 0 .2 Cv None a false true\n"
                              ".2 .2 .4 Pau None - false false\n"
                              ".4 .5 .7 Cv Other o false true\n")
            self.assertEqual(list(intervals(events, .7)), [(0., .2), (.4, .7)])
            with self.assertRaises(ValueError):
                list(intervals(events, .3))
