import tempfile
import unittest
from pathlib import Path

import numpy as np
from scipy.io.wavfile import write

from analysis import encode
from astra import decode
from experiment import run


class RoundTrip(unittest.TestCase):
    def test_voice(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            t = np.arange(12037) / 24000
            y = 5000 * np.sin(2 * np.pi * 270 * t)
            y[:1600] = 0
            y[-2400:] = np.random.default_rng(1).normal(size=2400) * 20
            source = root / "demo.wav"
            write(source, 24000, y.astype("<i2"))
            run(source, root / "out")
            p = root / "out/v1.koe"
            data = p.read_bytes()
            self.assertEqual(data[:6], b"KOE1\x01\x00")
            self.assertEqual(len(data), 16 + 52 * 51)
            self.assertEqual(data, encode(source))
            sr, z = decode(p)
            self.assertEqual((sr, len(z)), (24000, len(t)))
            self.assertGreater(np.std(z), 500)
            for bad in (data[:-1], data + b"x", b"", b"KEXP" + data[4:]):
                p.write_bytes(bad)
                with self.assertRaises(ValueError):
                    decode(p)
            write(source, 24000, np.zeros(480, dtype="<i2"))
            p.write_bytes(encode(source))
            self.assertFalse(decode(p)[1].any())


if __name__ == "__main__":
    unittest.main()
