import tempfile
from pathlib import Path
import unittest
import wave
import numpy as np

from event_delta import compare, pcm


class TestEventDelta(unittest.TestCase):
    def test_boundaries_and_extremes(self):
        ref = np.array([9, -32768, 3, 5, 7, 2], dtype="<i2")
        alt = np.array([8, 32767, 3, 1, 7, 3], dtype=">i2")
        r = compare(ref, alt, 6, [("a", 1, 3), ("b", 3, 5)])
        self.assertEqual((r["changed"], r["outside"]), (4, 2))
        a, b = r["events"]
        self.assertEqual((a["first_change"], a["maximum"], a["energy"]), (1, 65535, 65535**2))
        self.assertEqual((b["first_change"], b["maximum"], b["energy"]), (3, 4, 16))

    def test_different_leading_cuts(self):
        x = np.arange(10, dtype="i2")
        y = x[4:].copy()
        y[2] += 1
        r = compare(x[2:], y, 10, [("gone", 0, 3), ("partial", 3, 6),
                                    ("present", 6, 9)], cuts=(2, 4))
        self.assertEqual((r["start"], r["compared"], r["outside"]), (4, 6, 0))
        a, b, c = r["events"]
        self.assertEqual((a["complete"], a["observed"], a["maximum"]), (False, 0, None))
        self.assertEqual((b["complete"], b["changed"], b["energy"]), (False, 0, 0))
        self.assertEqual((c["complete"], c["changed"], c["first_change"]), (True, 1, 6))
        self.assertEqual(r, compare(y, x[2:], 10, [("gone", 0, 3), ("partial", 3, 6),
                                                  ("present", 6, 9)], cuts=(4, 2)))

    def test_empty_and_unchanged(self):
        x = np.arange(4, dtype="i2")
        r = compare(x, x, 4, [("a", 0, 4)])
        self.assertTrue(r["events"][0]["complete"])
        self.assertIsNone(r["events"][0]["first_change"])
        self.assertEqual(compare(x, -x, 4, [])["outside"], 3)

    def test_invalid_data(self):
        x = np.arange(4, dtype="i2")
        for a in (x[:-1], x.astype("f4"), x.reshape(2, 2), x.astype("u2")):
            with self.assertRaises(ValueError):
                compare(a, x, 4, [])
        for events in ([("a", -1, 1)], [("a", 0, 3), ("b", 2, 4)], [("a", 0, 5)],
                       [("a", 1, True)], [("a", 0, 2.)], [("", 1, 2)], [("a", 1, 1)]):
            with self.assertRaises(ValueError):
                compare(x, x, 4, events)
        for cuts in ((1, 0), (0, -1), (False, 0), (0,), (0, 0.)):
            with self.assertRaises(ValueError):
                compare(x, x, 4, [], cuts=cuts)

    def test_wave(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d)/"voice.wav"
            signs = np.array([0, -32768, 17, 32767], dtype="<i2")
            for fs, channels in ((24000, 1), (48000, 1), (24000, 2)):
                with wave.open(str(path), "wb") as f:
                    f.setnchannels(channels)
                    f.setsampwidth(2)
                    f.setframerate(fs)
                    f.writeframes(signs.tobytes())
                if (fs, channels) == (24000, 1):
                    np.testing.assert_array_equal(pcm(path), signs)
                    path.write_bytes(path.read_bytes()[:-2])
                    with self.assertRaises(ValueError):
                        pcm(path)
                else:
                    with self.assertRaises(ValueError):
                        pcm(path)
