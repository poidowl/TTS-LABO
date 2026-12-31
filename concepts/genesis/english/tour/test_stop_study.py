"""Unit checks for the acoustic landmark measurement, independent of ASR."""
import unittest

import numpy as np
from stop_readback import locate
from stop_study import candidates, landmark, summarise


class Release(unittest.TestCase):
    def test_stop_before_vowel_in_same_word(self):
        def phone(name, word, stress=None, i=0):
            return dict(phone=name, wordIndex=word, stress=stress, lo=i, hi=i+1)
        seq = [phone("D", 0), phone("EY", 0, 1, 1), phone("T", 0, None, 2),
               phone("AH", 1, 0, 3), phone("B", 2, None, 4), phone("R", 2, None, 5),
               phone("AA", 2, 1, 6), phone("G", 3, None, 7), phone("UW", 3, 1, 8)]
        self.assertEqual(list(candidates(seq)), [0, 7])
        seq[-1]["lo"] += 1
        self.assertEqual(list(candidates(seq)), [0])

    def test_timestamp_ignores_absolute_level_and_silence(self):
        pcm = np.zeros(16*200)
        self.assertIsNone(landmark(pcm, 20, 100, 190))
        pcm[16*74:16*77] = np.sin(2*np.pi*2100*np.arange(48)/16000)
        for gain in (0.025, 0.8):
            self.assertLessEqual(abs(landmark(pcm*gain, 20, 100, 190)-25), 2)
        self.assertIsNone(landmark(pcm, 86, 100, 190))
        self.assertIsNone(landmark(pcm, 20, 100, 110))

    def test_pcm_measurement_does_not_echo_the_requested_release(self):
        row = dict(id="case", phones=[["D", 0, 8, 0], ["EY1", 8, 19, 0]],
                   releases=[dict(phone="D", wordIndex=0, hi=8, leadMs=8)])
        a = np.zeros(16*200)
        a[16*50:16*53] = np.sin(2*np.pi*2100*np.arange(48)/16000)
        b = np.roll(a, 15*16)
        mark, = locate(row, a, b)
        self.assertLessEqual(abs(mark["before"]-30), 2)
        self.assertLessEqual(abs(mark["after"]-15), 2)
        row["releases"] *= 2
        with self.assertRaises(ValueError):
            list(locate(row, a, b))
        row["phones"][1][3] = 1
        with self.assertRaises(ValueError):
            list(locate(row, a, b))

    def test_median_is_per_place(self):
        records = [dict(phone="G", leadMs=x) for x in [3, 25, 26, 50]]
        records.append(dict(phone="D", leadMs=9))
        self.assertEqual(summarise(records), {"D": [1, 9], "G": [4, 25.5]})


if __name__ == "__main__":
    unittest.main()
