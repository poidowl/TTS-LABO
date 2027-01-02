import tempfile
import unittest
from pathlib import Path

import numpy as np
from scipy.io.wavfile import write

from air22 import pack
from analysis import encode
from astra import decode
from harmonic import encode_h24
from edge24 import encode_edge, separate, limit_air


class NoiseCeiling(unittest.TestCase):
    def test_limit(self):
        noise = np.random.default_rng(7).normal(0, .1, 2400)
        ceiling = np.zeros((40, 2))
        np.testing.assert_allclose(limit_air(noise, ceiling), noise, atol=1e-12)
        ceiling[:20] = -75
        y = limit_air(noise, ceiling)
        self.assertLess(np.std(y[:1100]), .001)
        np.testing.assert_allclose(y[1300:], noise[1300:], atol=1e-12)

    def test_decode(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'test.wav'
            x = np.zeros(4801, dtype='<i2')
            x[:2400] = np.sin(np.arange(2400)*np.pi/50)*5000
            write(p, 24000, x)
            h = encode_h24(p, pack(encode(p, 22, -115)))
            data = encode_edge(p, h)
            self.assertEqual(separate(data)[0], h)
            p.unlink()
            f = Path(tmp) / 'test.e24'
            f.write_bytes(data)
            sr, y = decode(f)
            self.assertEqual((sr, len(y)), (24000, len(x)))
            self.assertTrue(y.any())
            for bad in (data[:-1], data+b'x', b'E24A', data[:-1]+b'\xff'):
                f.write_bytes(bad)
                with self.assertRaises(ValueError):
                    decode(f)
