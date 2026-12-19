"""Isolate the metric without private assets or a speech engine."""
import unittest
import numpy as np
from onset_audit import inspect


class AttackAudit(unittest.TestCase):
    def test_outside_vs_inside(self):
        def energy(x, rate):
            return np.linalg.norm(x.reshape(-1, rate//100), axis=1, keepdims=True)
        a = np.repeat(np.arange(1., 15.), 480)
        b = a.copy()
        b[-480:] *= 10
        ref = np.zeros((14, 1))
        n, changed, delta, level = inspect(a, b, ref, [3], energy)
        self.assertEqual((n, changed), (5, 0))
        self.assertEqual(delta[2], 0)
        self.assertNotEqual(level[2], 0)
        b[6*480] *= 100
        _, changed, delta, _ = inspect(a, b, ref, [3], energy)
        self.assertEqual(changed, 1)
        self.assertNotEqual(delta[2], 0)

    def test_no_onsets(self):
        a = np.ones(4800)
        with self.assertRaisesRegex(ValueError, "no attack"):
            inspect(a, a, a[:10], [], lambda x, rate: x[:10])


if __name__ == '__main__':
    unittest.main()
