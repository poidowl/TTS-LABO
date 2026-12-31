"""No trained recognizers required for normalizer and bookkeeping checks."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from dialogue_asr import evaluate, normalize


class Readback(unittest.TestCase):
    def test_digits(self):
        self.assertEqual(normalize(["Gate 15.", "7:05", "At 2%.", "$9.99", "25:70"]),
                         [["gate", "fifteen"], ["seven", "oh", "five"], ["at", "two", "percent"],
                          "nine dollars and ninety nine cents".split(), ["25", "70"]])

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
