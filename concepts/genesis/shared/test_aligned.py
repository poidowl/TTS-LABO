"""Numeric fixtures only. All files are temporary and outside the checkout."""

import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import wave

import numpy as np

if __package__:
    from . import aligned
else:
    import aligned


class Aligned(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.out = self.folder / "speaker.laws.json"

    def fixture(self, rows, rate=24000, **meta):
        data = np.random.default_rng(42).integers(-4000, 4000, 4800, dtype="<i2")
        data[:600] = 0
        with wave.open(str(self.folder / "pair.wav"), "wb") as dst:
            dst.setparams((1, 2, rate, 0, "NONE", "NONE"))
            dst.writeframes(data.tobytes())
        (self.folder / "pair.json").write_text(json.dumps(dict(sample_rows=rows, **meta)))

    def test_profiles_by_source_language(self):
        for lang, keys in [("ja", ["ky", "a", "N"]), ("en", ["AH0", "AH1", "SH"]),
                           ("es", ["ch", "r", "o"]), ("ca", ["@", "E", "O"])]:
            with self.subTest(lang=lang):
                self.fixture([["SIL", 600], [keys[0], 600], *[[k, 1200] for k in keys]], lang=lang)
                aligned.write_laws(self.folder, self.out, lang)
                doc = json.loads(self.out.read_text())
                self.assertEqual(set(doc), {"version", "lang", "baseHz", "phones"})
                self.assertEqual((doc["version"], doc["lang"]), ("aligned-1", lang))
                self.assertIsNone(doc["baseHz"])
                phones = doc["phones"]
                self.assertEqual({k: v["n"] for k, v in phones.items()}, dict(zip(keys, [2, 1, 1])))
                for profile in phones.values():
                    self.assertEqual(set(profile), {"n", "rows"})
                    rows = np.asarray(profile["rows"])
                    self.assertEqual(rows.shape, (7, 134))
                    self.assertTrue(np.isfinite(rows).all())
                    db, ap = rows[:, :129], rows[:, 129:]
                    self.assertTrue(((db >= -80) & (db <= 22)).all())
                    self.assertTrue(((ap >= 0) & (ap <= 1)).all())
                    np.testing.assert_allclose((10 ** (db / 10)).mean(1), 1, atol=1e-6)
                if lang == "en":
                    self.assertEqual(phones, aligned.english.fit(self.folder)["phones"])
                self.assertEqual(self.out.stat().st_mode & 0o077, 0)
                self.out.unlink()

    def test_register_excludes_unreliable_estimates(self):
        signal = np.full(2400, 0.05)
        spans = [("i", 0, 2400), ("s", 0, 2400), ("a", 0, 120)]
        for hz, expected in [([190] * 18 + [0, 651], [190.0]), ([190] * 7, []),
                             ([0, 75, 698, np.nan] * 5, []), ([140, 340] * 10, [])]:
            with patch.object(aligned.pw, "dio", return_value=(np.array(hz), None)) as dio:
                self.assertEqual(list(aligned.vowel_registers(signal, spans)), expected)
                dio.assert_called_once()

    def test_invalid_inputs_write_nothing(self):
        for lang, rows in [("fr", [["a", 4800]]), ("en", [["AA", 4800]]),
                           ("es", [["@", 4800]]), ("ja", [["AH0", 4800]]),
                           ("ca", [["SIL", 4800]]), ("ja", [["a", 600], ["SIL", 4200]]),
                           ("ca", [["a", 4799]]), ("ca", [["a", 4801]]),
                           ("ca", [["a", -1], ["e", 4801]]), ("ca", [["i", 4800.0]]),
                           ("ca", [["a", True], ["i", 4799]]), ("ca", [[[], 4800]])]:
            with self.subTest(lang=lang, rows=rows):
                self.fixture(rows)
                with self.assertRaises(ValueError):
                    aligned.write_laws(self.folder, self.out, lang)
                self.assertFalse(self.out.exists())
        self.fixture([["a", 4800]], rate=48000)
        with self.assertRaisesRegex(ValueError, "24 kHz"):
            aligned.fit(self.folder, "ja")
        self.fixture([["a", 4800]], lang="es")
        with self.assertRaisesRegex(ValueError, "language"):
            aligned.fit(self.folder, "ca")

    def test_private_destination(self):
        self.out.write_text("preserve")
        with self.assertRaises(FileExistsError):
            aligned.write_laws(self.folder, self.out, "es")
        self.assertEqual(self.out.read_text(), "preserve")
        with self.assertRaisesRegex(ValueError, "laws.json"):
            aligned.write_laws(self.folder, self.folder / "file.json", "es")
        checkout = self.folder / "worktree"
        checkout.mkdir()
        (checkout / ".git").write_text("gitdir: /elsewhere")
        alias = self.folder / "alias"
        alias.symlink_to(checkout, target_is_directory=True)
        with self.assertRaisesRegex(ValueError, "outside Git"):
            aligned.write_laws(self.folder, alias / self.out.name, "es")


if __name__ == "__main__":
    unittest.main()
