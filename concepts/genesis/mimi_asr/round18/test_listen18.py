"""Synthetic guard tests and timing invariants. No evaluation recordings."""

import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from scipy.io import wavfile

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / f"round{i:02}") for i in range(17, 2, -1)]
import listen17
import listen18 as ear
import padding18


class WindowTests(unittest.TestCase):
    def test_placement(self):
        y = np.zeros(80000, dtype="<i2")
        y[20071:23456] = 400
        for seconds in (1, 2, 3, 8):
            x = padding18.resize(y, (20071, 23456), seconds)
            ix = np.flatnonzero(x)
            self.assertEqual(ix[0] % 160, 20071 % 160)
            np.testing.assert_array_equal(x[ix], y[20071:23456])
        with self.assertRaises(ValueError):
            padding18.resize(y, (20100, 23456), 3)
        self.assertIsNone(ear.span(y[:1000]))
        self.assertEqual(ear.span(y), (113, 159))
        y[74000] = 1200
        self.assertIsNone(ear.span(y))
        with self.assertRaises(ValueError):
            ear.span(np.array([np.nan]))

    def test_silence_and_single_line(self):
        t = np.arange(6400) / 16000
        for pulse in (np.zeros(len(t)), 5000 * np.sin(2 * np.pi * 900 * t)):
            x = np.pad(pulse, (16000, 57600))
            c = ear.inspect(x)
            self.assertFalse(c and c.supported)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "silence.wav"
            wavfile.write(path, 16000, np.zeros(80000, dtype="<i2"))
            out, _, _, _ = ear.decode(None, path)
            self.assertIs(out["R17"], out["R18"])
            self.assertFalse(out["R18"].segments)

    def test_vetoes(self):
        check = ear.Check(12, 66, 3, 3)
        for g in ("pass", "retry", "no_speech_evidence", "no_residual_periodicity"):
            r = listen17.Result([], g, "raw", False)
            self.assertIs(ear.retry(None, r, None, check), r)
        r = listen17.Result([("s", 0, 2)], "low", "raw", False)
        self.assertIs(ear.retry(None, r, None, check), r)
        r = listen17.Result([], "low", "raw", False)
        for weak in (None, ear.Check(1, 9, 2, 20), ear.Check(1, 9, 10, 1)):
            self.assertIs(ear.retry(None, r, None, weak), r)
        with self.assertRaises(ValueError):
            ear.retry(None, r, np.zeros(160), check)

    def test_timing(self):
        c = ear.Check(127, 161, 3, 3)
        old = listen17.Result([], "low", "raw", False)
        with (
            patch.object(ear.bg, "measurements", return_value={}),
            patch.object(ear.bed13, "route", return_value=({}, "pass", "raw", None)),
            patch.object(
                ear.listen17,
                "evaluate",
                return_value={"R12": [("_", 0, 13), ("s", 13, 34)]},
            ) as decode,
        ):
            y = ear.retry(None, old, np.zeros(80000), c)
            self.assertEqual(y.segments, [("_", 127, 140), ("s", 140, 161)])
            decode.return_value = {"R12": [("_", 0, 34)]}
            self.assertIs(ear.retry(None, old, np.zeros(80000), c), old)


if __name__ == "__main__":
    unittest.main()
