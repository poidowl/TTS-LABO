import unittest
import numpy as np

from order_probe import continuity, shape
from order_probe import order, cuts
from order_probe import edit


class OrderTests(unittest.TestCase):
    def test_direction(self):
        x = np.array([[[0.,0.],[1.,0.],p] for p in [(0.,0.),(1.,1.),(2.,0.)]])
        np.testing.assert_allclose(continuity(x), [0.,1.,2.])

    def test_level_independence(self):
        rng = np.random.default_rng(91)
        y = rng.normal(size=(10,8,240))
        z = y * rng.uniform(.05, 2., size=(10,8,1))
        np.testing.assert_allclose(shape(y), shape(z), atol=1e-12)

    def test_order_and_ties(self):
        x = np.arange(8, dtype=float).reshape(1,8,1)
        self.assertAlmostEqual(order(x, True)[0][0], .5/720)
        self.assertEqual(order(np.diff(x,axis=1),False)[0][0], .5)

    def test_controls(self):
        rng = np.random.default_rng(5)
        m = np.zeros((13,52),dtype='u1')
        m[:8,1] = 32
        m[:8,4:32] = rng.integers(90,110,size=(8,28))
        self.assertEqual(cuts(m).tolist(),[8])
        for method in ['shuffle','reverse','steps']:
            z, error = edit(m,method,0)
            self.assertLessEqual(error, .251)
            np.testing.assert_array_equal(z[0],m[0])
            np.testing.assert_array_equal(z[7:],m[7:])
            np.testing.assert_array_equal(z[:,:4],m[:,:4])
            np.testing.assert_array_equal(z[:,32:],m[:,32:])
            self.assertFalse(np.array_equal(z,m))


if __name__=='__main__':
    unittest.main()
