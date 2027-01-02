from pathlib import Path
import tempfile
import unittest

import numpy as np

from example import example
from guard import check, read


class GuardTest(unittest.TestCase):
    def setUp(self):
        self.x = np.random.default_rng(7).integers(0, 256, (80, 52), dtype=np.uint8)
        self.n = len(self.x) * 240

    def test_two_directions(self):
        for delta, move in [(-1, 'advance'), (1, 'delay')]:
            y = self.x.copy()
            y[10:30, 40:] = self.x[10+delta:30+delta, 40:]
            self.assertEqual(check((self.n, self.x), (self.n, y)), dict(
                decision=move, first_frame=10, end_exclusive=30, changed_rows=20))

    def test_no_change_and_changed_context(self):
        a = (self.n, self.x)
        self.assertEqual(check(a, a)['decision'], 'same')
        self.assertEqual(check(a, (self.n-1, self.x))['decision'], 'hold')
        for k in [0, 28, 39, 51]:
            y = self.x.copy()
            y[15, k] ^= 1
            self.assertEqual(check(a, (self.n, y))['decision'], 'hold')

    def test_ties_and_conflicting_edits(self):
        x = self.x
        y = x.copy()
        y[10:20, 40:] = x[9:19, 40:]
        y[20:30, 40:] = x[21:31, 40:]
        self.assertEqual(check((self.n, x), (self.n, y))['decision'], 'hold')
        x[:, 40:] = (np.arange(len(x)) % 2)[:, None]
        y = x.copy()
        y[10:30, 40:] = x[9:29, 40:]
        self.assertEqual(check((self.n, x), (self.n, y))['decision'], 'hold')

    def test_payload(self):
        with tempfile.TemporaryDirectory() as d:
            demo = Path(d) / 'demo'
            example(demo)
            f = demo / 'base.koe'
            n, x = read(f)
            self.assertEqual((n, x.shape), (21600, (90, 52)))
            data = f.read_bytes()
            for invalid in [b'', data[:16], data[:-1], data+b'X', b'NOPE'+data[4:]]:
                f.write_bytes(invalid)
                with self.assertRaises(ValueError):
                    read(f)


if __name__ == '__main__':
    unittest.main()
