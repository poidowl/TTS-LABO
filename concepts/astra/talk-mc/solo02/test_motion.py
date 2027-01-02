import unittest
import numpy as np
from motion import features, score, split, N


class MotionTest(unittest.TestCase):
    def setUp(self):
        self.x = np.random.default_rng(27).normal(size=(200, N))

    def test_gain(self):
        a, b = features(self.x)
        c, d = features(self.x * 0.02)
        np.testing.assert_array_equal(a, c)
        np.testing.assert_allclose(b, d, atol=1e-8)

    def test_held_out(self):
        train, threshold, _ = next(split(self.x))
        self.x[:40] *= 0
        changed, cutoff, _ = next(split(self.x))
        np.testing.assert_array_equal(train, changed)
        self.assertEqual(threshold, cutoff)

    def test_partial_is_metadata(self):
        _, x = features(self.x)
        y = x.copy()
        y[:, -1] = 1
        np.testing.assert_array_equal(score(x, x)[0], score(x, y)[0])

    def test_silent_reference(self):
        with self.assertRaises(ValueError):
            features(self.x*0)


if __name__ == '__main__':
    unittest.main()
