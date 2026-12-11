import tempfile
import unittest
from pathlib import Path

import numpy as np
from scipy.io.wavfile import write

from air22 import pack, expand
from analysis import encode
from astra import decode
from harmonic import encode_h24, unpack


class Harmonics(unittest.TestCase):
    def test_round_trip(self):
        with tempfile.TemporaryDirectory() as tmp:
            wav = Path(tmp) / "source.wav"
            path = Path(tmp) / "voice.h24"
            t = np.arange(12037) / 24000
            for gain in (0, 5000):
                x = gain * np.sin(2 * np.pi * 240 * t)
                x[:2400] = 0
                write(wav, 24000, x.astype('<i2'))
                core = pack(encode(wav, 22, -115))
                data = encode_h24(wav, core)
                self.assertEqual(unpack(data)[0], expand(core))
                self.assertEqual(data[4:len(core)], core[4:])
                self.assertEqual(len(data) > len(core), bool(gain))
                path.write_bytes(data)
                wav.unlink()
                for mode in (True, False):
                    sr, y = decode(path, magnitude_only=mode)
                    self.assertEqual((sr, len(y)), (24000, len(x)))
                    self.assertEqual(bool(y.any()), bool(gain))
                for bad in (data[:-1], data + b'x', b'H24A', b'H24A\x02' + data[5:]):
                    with self.assertRaises(ValueError):
                        unpack(bad)
