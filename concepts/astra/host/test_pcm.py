import unittest

import numpy as np

from pcm import compare


class PulseTest(unittest.TestCase):
    def test_controls(self):
        t = np.arange(24000) / 24000
        body = np.cos(600 * np.pi * t) * (1 + .7 * np.cos(40 * t**2))
        air = .08 * np.cos(12500 * np.pi * t) * (1 + .9 * np.cos(90 * t**2))
        x = body + air
        for frames, want in [(-240, 'delay'), (0, 'keep'), (240, 'advance')]:
            y = np.roll(body + np.roll(air, frames), 288) * .5
            self.assertEqual(compare(x, y)['decision'], want)

    def test_silence_and_length(self):
        x = np.zeros(24000)
        for local in (True, False):
            self.assertEqual(compare(x, x, local)['decision'], 'hold')
            with self.assertRaises(ValueError):
                compare(x, x[:-1], local)
