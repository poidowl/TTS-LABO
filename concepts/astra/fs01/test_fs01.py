import unittest
import numpy as np
import free


class Fs01(unittest.TestCase):
    def test_silence_and_tail(self):
        for n in (1, 479, 480, 481, 960, 961):
            b = free.encode(np.zeros(n))
            self.assertEqual(len(b), 16 + 52 * ((n + 479) // 480))
            np.testing.assert_array_equal(free.decode(b), np.zeros(n))

    def test_independent_tones(self):
        t = np.arange(4800) / 48000
        x = .4 * np.sin(2*np.pi*271*t) + .2 * np.cos(2*np.pi*937*t)
        b = free.encode(x)
        hz = [free.ATOM.unpack_from(b, 16 + 52*4 + 4*k)[0] / 4 for k in (0, 1)]
        np.testing.assert_allclose(hz, [271, 937], atol=2)
        y = free.decode(b)
        self.assertGreater(np.corrcoef(x, y)[0, 1], .98)

    def test_residual_replay(self):
        x = np.random.default_rng(0).normal(0, .1, 4801)
        b = free.encode(x)
        y = free.decode(b)
        self.assertTrue(np.isfinite(y).all())
        self.assertGreater(y.std(), 0)
        np.testing.assert_array_equal(y, free.decode(b))

    def test_invalid(self):
        b = free.encode(np.zeros(480))
        for bad in (b[:10], b[:-1], b + b'x', b'KOE1' + b[4:]):
            with self.assertRaises(ValueError):
                free.decode(bad)


if __name__ == "__main__":
    unittest.main()
