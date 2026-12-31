"""No trained recognizers required for normalizer and bookkeeping checks."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
import wave
from turns import segment, read_turns
from dialogue_asr import evaluate, normalize


class Readback(unittest.TestCase):
    def test_digits(self):
        self.assertEqual(normalize(["Gate 15.", "7:05", "At 2%.", "$9.99", "25:70"]),
                         [["gate", "fifteen"], ["seven", "oh", "five"], ["at", "two", "percent"],
                          "nine dollars and ninety nine cents".split(), ["25", "70"]])

    def test_turn_split_preserves_every_sample(self):
        turns = [dict(text="Hello!", startMs=4, endMs=10),
                 dict(text="What?", startMs=30, endMs=70)]
        source = bytes(range(240))*32
        with TemporaryDirectory() as d:
            path = Path(d) / "speech.wav"
            with wave.open(str(path), "wb") as out:
                out.setparams((1, 2, 48000, 0, "NONE", "not compressed"))
                out.writeframes(source)
            parts = list(segment(path, turns))
            self.assertEqual(parts[0][1], 960)
            self.assertEqual(source, b"".join(pcm for _, _, pcm in parts))
            heard = []
            def inspect(f):
                with wave.open(str(f), "rb") as wav:
                    heard.append(wav.readframes(wav.getnframes()))
                return "yes"
            self.assertEqual(len(read_turns(path, turns, inspect)), 2)
            self.assertEqual(b"".join(heard), source)
            with self.assertRaises(ValueError):
                list(segment(path, turns[::-1]))

    def test_transcript(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            path = root / "manifest.json"
            item = dict(id="a", text="At 2%.", spoken="At two percent",
                        plain="a.wav", acted="b.wav")
            path.write_text(json.dumps([item]))
            for name in ("a.wav", "b.wav"):
                (root / name).touch()
            result = evaluate(path, lambda f: "At 2%." if f.name == "a.wav" else "At 3%.")
            self.assertEqual(result["aggregate"]["words"], 3)
            self.assertEqual(result["aggregate"]["plain"]["edits"], 2)
            self.assertEqual(result["expanded"]["plain"]["edits"], 0)
            self.assertEqual(result["expanded"]["acted"]["edits"], 1)
            path.write_text(json.dumps([item, item]))
            with self.assertRaises(ValueError):
                evaluate(path, lambda _: "no")


if __name__ == "__main__":
    unittest.main()
