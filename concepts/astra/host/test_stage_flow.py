import tempfile
import struct
import unittest
from pathlib import Path

import numpy as np

from stage_flow import CASES, load, measure, report


class FlowTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.header = struct.pack("<4sHIIH", b"KOE1", 1, 24000, 481, 240)
        for tag in CASES:
            folder = self.root / tag
            folder.mkdir()
            rows = np.zeros((3, 52), "u1")
            rows[0, 1] = 25
            rows[0, 4] = int(tag[0])
            (folder / "score.koe").write_bytes(self.header + rows.tobytes())
            x = np.zeros(481, "<f4")
            x[0] = .5
            x[1] = .25*int(tag[0])
            x[2] = .125*int(tag[1])
            x.tofile(folder / "raw.f32")
            x[240] = .125*int(tag[1])
            x.tofile(folder / "level.f32")
            x[480] = .5 * int(tag == "11")
            x.tofile(folder / "out.f32")

    def test_calibration_and_spill(self):
        r = report(self.root)
        self.assertEqual(r["score"]["fields"]["body"], 1)
        self.assertEqual(r["score"]["rows"], 1)
        self.assertEqual(r["energy"]["raw"]["delta_energy"]["interaction"], 0.)
        self.assertEqual(r["energy"]["out"]["delta_energy"]["interaction"], .25)
        self.assertEqual(r["changes"]["11"]["raw"]["unvoiced"], 0)
        self.assertEqual(r["changes"]["11"]["level"]["outside_raw"], 1)
        self.assertEqual(r["changes"]["11"]["out"]["outside_raw"], 2)

    def test_mixed_interventions_are_rejected(self):
        score = self.root / "01/score.koe"
        data = bytearray(score.read_bytes())
        data[19] = 18
        score.write_bytes(data)
        with self.assertRaisesRegex(ValueError, "toggle"):
            report(self.root)

    def test_short_and_nonfinite(self):
        x = self.root / "00/raw.f32"
        x.write_bytes(b"short")
        with self.assertRaisesRegex(ValueError, "duration"):
            load(x.parent)
        np.full(481, np.nan, "<f4").tofile(x)
        with self.assertRaisesRegex(ValueError, "nonfinite"):
            load(x.parent)
        (x.parent / "score.koe").write_bytes(b"KO")
        with self.assertRaisesRegex(ValueError, "header"):
            load(x.parent)
        with self.assertRaises(ValueError):
            measure([1], [], [0], [0])


if __name__ == "__main__":
    unittest.main()
