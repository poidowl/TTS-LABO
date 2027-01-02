import tempfile
import unittest
from pathlib import Path

import numpy as np
from scipy.io.wavfile import write

from air22 import pack, expand
from analysis import encode
from astra import decode


class Compact(unittest.TestCase):
    def test_payload(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "test.wav"
            write(p, 24000, np.zeros(241, dtype="<i2"))
            raw = bytearray(encode(p, 22, -115))
            raw[56:62] = bytes([255, 247, 0, 143, 139, 1])
            blob = pack(raw)
            self.assertEqual(len(blob), 16 + 52 * 2)
            self.assertEqual(blob[56:60], bytes([255, 0xfe, 0x01, 0]))
            self.assertEqual(expand(blob)[56:62], bytes([255, 247, 0, 143, 0, 0]))
            self.assertEqual(pack(expand(blob)), blob)
            p = Path(tmp) / "test.k22"
            p.write_bytes(pack(encode(Path(tmp) / "test.wav", 22, -115)))
            self.assertFalse(decode(p)[1].any())
            for bad in (blob[:-1], blob + b"x", b"K22A", b"K22A\x02" + blob[5:]):
                p.write_bytes(bad)
                with self.assertRaises(ValueError):
                    decode(p)
