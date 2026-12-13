import sys
import unittest
from pathlib import Path

import numpy as np

from cycle_shift import across_phases, repeating, scan
from cycle_stress import gates, signal

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
try:
    from analysis import encode
finally:
    sys.path.pop(0)


class PhaseTest(unittest.TestCase):
    def test_circular_shift_of_same_tone(self):
        table = scan(encode)
        self.assertEqual(len(table), 15)
        for row in table:
            self.assertEqual(row["rows"], 12)
            self.assertEqual(row["paired"], [18]*12)
            self.assertEqual(row["encoded"], row["detail"])
        self.assertEqual(table[0]["encoded"], [18]*12)
        self.assertEqual(table[2]["encoded"], [0]*12)
        self.assertEqual(sum(x == 18 for r in table for x in r["encoded"]), 60)

    def test_roll_does_not_change_spectrum(self):
        for hz in (200, 300, 400):
            y = repeating(hz)
            for n in (1, 13, 40, 60, 91):
                np.testing.assert_allclose(abs(np.fft.rfft(y)),
                                           abs(np.fft.rfft(np.roll(y,n))), atol=1e-7)

    def test_phase_and_subtone_are_not_amplitude_alternation(self):
        for hz in (200, 300, 400):
            for kind in ("phase", "subtone", "alternate"):
                y = signal(kind, hz, 7)
                x = across_phases(y/32768., np.full(36,hz))[12:24]
                size, agree, _, paired = gates(x)
                self.assertTrue(np.all(size & agree))
                self.assertTrue(np.all(paired == (kind == "alternate")))

    def test_quiet_and_invalid_inputs(self):
        self.assertEqual(across_phases(np.zeros(240), [0]).shape, (0,5))
        x = across_phases(np.zeros(240), [200])
        self.assertTrue(np.isfinite(x).all())
        self.assertFalse(gates(x)[-1].any())
        for bad in ([-20], [float("nan")], [0, 0]):
            with self.assertRaises(ValueError):
                across_phases(np.zeros(240), bad)
        for hz in (0, 270, 600):
            with self.assertRaises(ValueError):
                repeating(hz)
        with self.assertRaises(ValueError):
            repeating(200, count=35)


if __name__ == "__main__":
    unittest.main()
