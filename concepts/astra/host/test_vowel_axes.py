"""Synthetic sensitivity, grouping and malformed-input controls."""
import tempfile
from pathlib import Path
import unittest

import numpy as np

from vowel_axes import evaluate, read


def data():
    groups = np.repeat(['one', 'two', 'three'], 5)
    labels = np.tile(np.arange(5), 3)
    x = np.broadcast_to(labels[:, None, None], (15, 2, 5)).astype(float).copy()
    x[:, :, 4] *= 6
    return groups, labels, x


class VowelAxes(unittest.TestCase):
    def test_same_pair_reverses_direction(self):
        groups, labels, x = data()
        # Alter H6 before, H2..5 after. Neither observation is a listening vote.
        x[0, 0, 4] = 24
        x[0, 1, :4] = 4
        ref = (groups[5:], labels[5:], x[5:])
        r = evaluate((groups[:5], labels[:5], x[:5]), ref)
        self.assertEqual(len(r['subsets']), 31)
        self.assertEqual(r['subsets']['23456']['ao'], [1, 0])
        self.assertEqual(r['subsets']['2345']['ao'], [0, 1])
        self.assertEqual(r['counts']['with6']['fewer'], 16)
        self.assertEqual(r['counts']['without6']['more'], 15)

    def test_repeated_text_cannot_train_its_own_class(self):
        g, labels, x = data()
        self.assertEqual(evaluate((g, labels, x))['subsets']['6']['all'], [0, 0])
        g[labels == 4] = 'one'
        with self.assertRaisesRegex(ValueError, 'five vowels'):
            evaluate((g, labels, x))
        with self.assertRaisesRegex(ValueError, 'test groups'):
            evaluate(data(), data())

    def test_missing_axis_or_label_and_tie_diagnostic(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / 'test.tsv'
            for line in ('', 'g\ta\t1', 'g\tx' + '\t1' * 10,
                         'g\to\tnan' + '\t1'*9, '\ti' + '\t1'*10):
                p.write_text(line, encoding='utf-8')
                with self.assertRaises(ValueError):
                    read(p)
            p.write_text(''.join(g + '\t' + v + '\t1'*10 + '\n'
                                 for g in ('A', 'B') for v in 'aiueo'), encoding='utf-8')
            r = evaluate(read(p))
            self.assertEqual(r['subsets']['6']['ties'], [10, 10])


if __name__ == '__main__':
    unittest.main()
