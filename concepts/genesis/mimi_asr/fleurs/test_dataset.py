import io
import itertools
import unittest
import wave

import dataset
import numpy as np
from scipy.io import wavfile


class Data(unittest.TestCase):
    def test_choose(self):
        rows = [
            ["1", "z.wav", "なあに", "", "", "12345", ""],
            ["1", "a.wav", "なあに", "", "", "40000", ""],
            ["2", "b.wav", "なーに", "", "", "10000", ""],
            ["3", "c.wav", "きのう", "", "", "99999", ""],
            ["4", "d.wav", "えABC", "", "", "40000", ""],
            ["5", "e.wav", "いのち", "", "", "70000", ""],
        ]
        table = dict(
            zip(
                [r[2] for r in rows],
                ["ani", "ani", "ani", "iou", "ai", "zx"],
                strict=True,
            )
        )

        def run(ls):
            return dataset.choose(
                ls, "aniou", set(), {tuple("iou")}, str, table.__getitem__
            )

        a, why = run(rows)
        self.assertEqual(len(a), 2)
        self.assertEqual({v[2] for v in a.values()}, {"simple", "other"})
        self.assertEqual(why, {"unrepresented": 1, "repeat_or_overlap": 3})
        for p in itertools.permutations(rows[:4]):
            self.assertEqual(run([*p, *rows[4:]]), (a, why))

    def test_pcm(self):
        w = io.BytesIO()
        samples = np.tile(np.array([-1.0, 0.0, 0.5, 0.25, 1.4], dtype="f"), 1000)
        wavfile.write(w, 16000, samples)
        result, _, clipped = dataset.convert(w.getvalue(), len(samples))
        self.assertEqual(clipped, 1000)
        with wave.open(io.BytesIO(result)) as wav:
            self.assertEqual(wav.getnframes(), len(samples))
            self.assertEqual(wav.getframerate(), 16000)
            v = np.frombuffer(wav.readframes(5), "<i2")
            self.assertEqual(list(v), [-32768, 0, 16384, 8192, 32767])
        with self.assertRaises(ValueError):
            dataset.convert(w.getvalue(), len(samples) - 1)
        w = io.BytesIO()
        samples[2] = np.nan
        wavfile.write(w, 16000, samples)
        with self.assertRaises(ValueError):
            dataset.convert(w.getvalue(), len(samples))


if __name__ == "__main__":
    unittest.main()
