import unittest

import numpy as np

from carry import extend


class TailTest(unittest.TestCase):
    def test_evidence(self):
        rng = np.random.default_rng(327)
        for hz in (125, 250, 400, 550):
            f = np.r_[np.full(8, float(hz)), np.zeros(10)]
            t = np.arange(len(f)*240)/24000
            v = .1*np.sin(2*np.pi*hz*t)
            for _ in range(50):
                noise = rng.normal(0, .04, len(v))
                x = v+noise
                x[8*240:] = noise[8*240:]
                np.testing.assert_array_equal(extend(x, f), f)
            x = v.copy()
            x[12*240:] = 0
            g = extend(x, f)
            np.testing.assert_array_equal(g[:8], f[:8])
            np.testing.assert_allclose(g[8:11], hz, rtol=.03)
            self.assertFalse(g[13:].any())

    def test_ineligible(self):
        for f in (np.zeros(20), np.r_[np.full(7, 300.), np.zeros(8)],
                  np.r_[np.full(8, 300.), np.zeros(4), 300.]):
            x = np.sin(np.arange(len(f)*240)*np.pi/40)
            np.testing.assert_array_equal(extend(x, f), f)


if __name__ == '__main__':
    unittest.main()
