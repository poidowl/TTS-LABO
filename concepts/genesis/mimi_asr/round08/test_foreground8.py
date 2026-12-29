"""Checks on known shapes, filtering decisions, short inputs and non-speech."""

import unittest

import background7 as bg
import foreground8 as fg
import numpy as np
from corrupt import background
from loop4 import low


class TestMovement(unittest.TestCase):
    def test_no_claim_short_or_empty(self):
        for mel in (np.ones((100, 32)), np.zeros((100, 32)), np.eye(32)):
            self.assertIsNone(fg.movement(mel))
            self.assertIsNone(fg.reject(fg.movement(mel)))
        self.assertEqual(fg.mode(None), "raw")

    def test_scale_invariance_and_reference(self):
        rng = np.random.default_rng(338)
        x = rng.uniform(0.1, 1, size=(111, 32))
        x[:, [0, 3]] *= 9
        backup = x.copy()
        m = fg.movement(x)
        other = fg.movement(x * 42)
        mass = x / x.sum(axis=1)[:, None]
        q = np.sqrt(mass)
        averaged = np.array(
            [
                row.mean(0)
                for row in (
                    np.pad(q, ((2, 2), (0, 0)), mode="symmetric")[i : i + 5]
                    for i in range(len(x))
                )
            ]
        )
        averaged /= np.linalg.norm(averaged, axis=1)[:, None]
        sim = np.array(
            [sum(a * b) for a, b in zip(averaged[5:], averaged[:-5], strict=True)]
        )
        self.assertAlmostEqual(m.similarity, float(np.quantile(sim, 0.04)))
        for field in vars(m):
            self.assertAlmostEqual(getattr(other, field), getattr(m, field))
        np.testing.assert_equal(x, backup)

    def test_switch(self):
        a = {
            "floor": np.ones(256),
            "span": 15,
            "spread": 0.72,
            "motion": 6.0,
            "typical": 5.0,
        }
        self.assertAlmostEqual(fg.entropy(a), np.log(256))
        self.assertEqual(fg.mode(a), "tracking")
        a["floor"][10:] = 0
        self.assertEqual(fg.mode(a), "raw")
        self.assertEqual(fg.mode(dict(a, spread=0.25)), "fixed")
        self.assertEqual(fg.mode(dict(a, spread=0.25, span=36)), "raw")
        # Slow periodic low-frequency pitch movement is not a sufficient veto.
        self.assertIsNone(fg.reject(fg.Movement(0.92, 1.2, 1.7, 0.45, 0.01)))
        self.assertEqual(fg.reject(fg.Movement(0.92, 2.1, 2.8, 0.45, 0.01)), "rumble")
        self.assertEqual(fg.reject(fg.Movement(0.65, 1.0, 1.2, 0.83, 0.21)), "tone")

    def test_silence_and_negative_probes(self):
        for kind in ("silence", "swell", "warble", "motor", "sweep", "hiss"):
            samples = background(kind, 16000, 48000, 3535)
            x = np.rint(samples / max(1e-12, np.max(abs(samples))) * 15000)
            copy = x.copy()
            f = bg.measurements(x / 32768.0, 16000)
            if low(f):
                self.assertIsNone(fg.retry(f, x, bg.analyse(x)))
            else:
                self.assertIsNotNone(fg.reject(fg.movement(f["mel"])))
            np.testing.assert_equal(x, copy)


if __name__ == "__main__":
    unittest.main()
