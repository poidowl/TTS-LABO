import struct
import unittest
import tempfile
from pathlib import Path
from types import SimpleNamespace

import numpy as np

from sieve import analyze, fit, restore, stress


def utterance(n=64, offset=0):
    frames = np.zeros((n, 132), "u1")
    freqs = np.array([290, 580, 1160, 1450, 2320, 3480, 4640, 6960])
    frames[:, :32:4] = (freqs*4) % 256
    frames[:, 1:32:4] = (freqs*4) // 256
    t = np.linspace(0, np.pi, n)
    frames[:, 2:32:4] = np.rint(148+20*np.sin(t[:, None]) + offset
                                 - 3*np.arange(8) + np.sin(4*t[:, None])*np.arange(8)/2)
    frames[:, 96:] = np.rint(80+20*np.sin(t[:, None]))
    frames[:, 3:32:4] = np.arange(n)[:, None]*3
    return struct.pack("<4sIII", b"FS01", 48000, 480*n, n)+frames.tobytes()


class TestSieve(unittest.TestCase):
    def setUp(self):
        self.model = fit([utterance(60), utterance(80, 1)], 3)
        self.ref = utterance()

    def test_magnitude_only(self):
        altered = stress(self.ref, "chaos", 91)
        self.assertEqual(restore(altered, self.model, 0), altered)
        fixed = restore(altered, self.model)
        self.assertEqual(fixed[:16], altered[:16])
        self.assertEqual(restore(altered, self.model), fixed)
        for slot in [0, 1, 3]:
            np.testing.assert_array_equal(analyze(altered)[0][:, slot:96:4],
                                          analyze(fixed)[0][:, slot:96:4])
        quiet = self.ref[:16]+bytes(len(self.ref)-16)
        self.assertEqual(restore(quiet, self.model), quiet)

    def test_recovery(self):
        reference = analyze(self.ref)[0].astype(float)
        def error(data):
            return np.abs(analyze(data)[0]-reference).mean()
        for case in ("tilt", "chaos", "flat"):
            damaged = stress(self.ref, case, 10)
            self.assertLess(error(restore(damaged, self.model)), error(damaged), case)

    def test_followup_uses_resonance_result(self):
        from institute import run

        def resonance(ctx, spec, out):
            return dict(summary=dict(test_after_db=2), features=[])

        def sieve(ctx, spec, out):
            return dict(summary=dict(source=spec.get("source")), features=[])

        ctx = SimpleNamespace(complete={})
        args = SimpleNamespace(jobs=2, waves=2, model="")
        with tempfile.TemporaryDirectory() as tmp:
            run(ctx, Path(tmp), args, dict(resonance=resonance, sieve=sieve),
                [dict(method="resonance"), dict(method="sieve")])
        self.assertEqual(ctx.complete["r2-1"]["summary"]["source"], "r1-1")

    def test_reject_wrong_codec_and_insufficient_data(self):
        with self.assertRaises(ValueError):
            analyze(b"KOE1"+self.ref[4:])
        with self.assertRaises(ValueError):
            fit([utterance(10)], 3)
        with self.assertRaises(ValueError):
            restore(self.ref, self.model, 2)


if __name__ == "__main__":
    unittest.main()
