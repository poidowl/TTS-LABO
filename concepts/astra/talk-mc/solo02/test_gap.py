import unittest

import numpy as np

from gap_probe import analyse, fit, pitch, split


class GapTest(unittest.TestCase):
    def setUp(self):
        self.m = np.full((60, 52), 80, dtype='u1')
        self.m[:, :2] = (0, 50)  # 400 Hz
        self.m[:5, :2] = 0
        self.m[:, 8] = 0
        t = np.arange(len(self.m)*240)/24000
        self.voice = .1*np.cos(2*np.pi*400*t)
        self.between = .03*np.cos(2*np.pi*600*t)

    def test_between_lines(self):
        y = np.stack([self.voice, self.voice+self.between])
        f = pitch(self.m)
        j, p = analyse(y, f)
        a, b = split(p, f[j], 0, 2000)
        self.assertGreater(np.median(b[1]-b[0]), 30)
        self.assertLess(abs(np.median(a[1]-a[0])), .01)
        for mode in ('air', 'tone', 'both'):
            out = fit(self.m, y, mode)
            np.testing.assert_array_equal(out == 0, self.m == 0)
            np.testing.assert_array_equal(out[:5], self.m[:5])
            np.testing.assert_array_equal(out[:, :4], self.m[:, :4])
            np.testing.assert_array_equal(out[:, 32:40], self.m[:, 32:40])
            if mode == 'tone':
                np.testing.assert_array_equal(out[:, 40:], self.m[:, 40:])
            else:
                self.assertLess(out[30, 43], self.m[30, 43])

    def test_identity(self):
        y = np.stack([self.voice, self.voice])
        np.testing.assert_array_equal(fit(self.m, y, 'both'), self.m)


if __name__ == '__main__':
    unittest.main()
