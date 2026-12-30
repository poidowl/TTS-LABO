"""Keep the original boundaries and PCM intact in the context experiment."""

import unittest

import numpy as np
from isolate13 import clustered, extract, regions, summarise


class Isolate(unittest.TestCase):
    def test_keep_internal_pause(self):
        s = "_i_" + "a" * 19 + "__a__" + "i_" + "a" * 19
        trace = [(c, 6 * i, 6 * i + 6) for i, c in enumerate(s)]
        self.assertEqual(list(regions(trace)), [(18, 150, 20)])
        pcm = np.arange(len(trace) * 6 * 160, dtype=np.int16)
        for trim in (0, 12):
            x = extract(pcm, 18, 150, trim)
            self.assertTrue(np.shares_memory(x, pcm))
            np.testing.assert_equal(x, pcm[(18 + trim) * 160 : (150 - trim) * 160])
        trace[-1] = ("a", 3, 9)
        with self.assertRaises(ValueError):
            list(regions(trace))

    def test_no_padding(self):
        pcm = np.zeros(32000, dtype=np.int16)
        for a, b, trim in [(0, 201, 0), (-1, 100, 12), (5, 28, 12), (30, 60, -1)]:
            with self.assertRaises(ValueError):
                extract(pcm, a, b, trim)

    def test_peak_bins(self):
        for b in (260, 261, 262, 263, 264):
            wave = np.sin(np.arange(8192) * 2 * np.pi * b / 4096)
            self.assertEqual(clustered(wave), 261 <= b <= 263)

    def test_different_denominators(self):
        s = summarise(
            [
                (3, 22, True, "low", []),
                (3, 25, True, "pass", []),
                (5, 23, False, "retry", ["a", "o"]),
            ],
            0,
        )
        self.assertEqual(
            (s["clips"], s["spans"], s["clips_with_peak"], s["peak_261_263"]),
            (2, 3, 1, 2),
        )
        self.assertEqual((s["accepted"], s["empty"], s["isolated_a"]), (2, 2, 1))


if __name__ == "__main__":
    unittest.main()
