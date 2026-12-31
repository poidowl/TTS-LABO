"""Exercise local fitting on temporary numeric fixtures only."""

import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import wave

import numpy as np

if __package__:
    from . import fit
else:
    import fit


class EnglishFit(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.out = self.folder / "speaker.laws.json"

    def fixture(self, rows, rate=24000, count=4800):
        # White noise tests the WORLD analysis path without a recorded voice.
        data = np.random.default_rng(52).integers(-4000, 4000, count, dtype="<i2")
        data[:600] = 0
        with wave.open(str(self.folder / "test.wav"), "wb") as dst:
            dst.setparams((1, 2, rate, 0, "NONE", "NONE"))
            dst.writeframes(data.tobytes())
        (self.folder / "test.json").write_text(json.dumps({"sample_rows": rows}))

    def test_world_analysis_and_private_output(self):
        self.fixture([["B", 600], ["AH0", 1273], ["AH0", 927], ["SIL", 600],
                      ["M", 0], ["AH1", 700], ["SH", 700]])
        fit.write_laws(self.folder, self.out)
        doc = json.loads(self.out.read_text())
        self.assertEqual(set(doc), {"version", "phones"})
        self.assertEqual(doc["version"], "en-1")
        self.assertEqual({k: v["n"] for k, v in doc["phones"].items()},
                         {"AH0": 2, "AH1": 1, "SH": 1})
        for profile in doc["phones"].values():
            self.assertEqual(set(profile), {"n", "rows"})
            rows = np.asarray(profile["rows"])
            self.assertEqual(rows.shape, (7, 134))
            self.assertTrue(np.isfinite(rows).all())
            np.testing.assert_allclose((10 ** (rows[:, :129] / 10)).mean(1), 1, atol=1e-6)
            self.assertTrue(((rows[:, 129:] >= 0) & (rows[:, 129:] <= 1)).all())
        self.assertEqual(self.out.stat().st_mode & 0o077, 0)
        self.assertEqual(len(list(self.folder.iterdir())), 3)

    def test_optional_rhythm_uses_eligible_label_spans_per_stress(self):
        # A silent B, a sub-15 ms AH0 and an over-450 ms SH get no duration vote.
        labels = [["B", 600], ["AH0", 360], ["AH0", 960], ["AH0", 1440],
                  ["AH0", 120], ["AH1", 10800], ["SH", 10920]]
        self.fixture(labels, count=sum(n for _, n in labels))
        fit.write_laws(self.folder, self.out, rhythm=True)
        phones = json.loads(self.out.read_text())["phones"]
        self.assertEqual(set(phones), {"AH0", "AH1", "SH"})
        self.assertEqual(phones["AH0"]["n"], 4)
        self.assertEqual(phones["AH0"]["rhythm"], {"n": 3, "medianMs": 40})
        self.assertEqual(phones["AH1"]["rhythm"], {"n": 1, "medianMs": 450})
        self.assertNotIn("rhythm", phones["SH"])
        for profile in phones.values():
            profile.pop("rhythm", None)
        self.assertEqual(phones, fit.fit(self.folder)["phones"])

    def test_outlier_and_unstable_frames(self):
        self.fixture([["SIL", 600], ["EY1", 1200], ["EY1", 1200], ["EY1", 1200], ["S", 600]])
        power = np.ones((35, 513))
        power[:20, 4] = 10
        power[20:30, 4] = 1000
        power[30, 0] = np.nan
        power[31, 0] = np.inf
        power[32] = 0
        ap = np.full_like(power, 0.45)
        ap[33, 128] = np.nan
        ap[34, 512] = 1.1
        with patch.object(fit.pw, "cheaptrick", return_value=power), \
                patch.object(fit.pw, "d4c", return_value=ap):
            phones = fit.fit(self.folder)["phones"]
        self.assertEqual(set(phones), {"EY1"})
        self.assertEqual(phones["EY1"]["n"], 3)
        rows = np.asarray(phones["EY1"]["rows"])
        np.testing.assert_allclose(rows[:, 1] - rows[:, 0], 10, atol=1e-6)
        np.testing.assert_allclose(rows[:, 129:], 0.45)

    def test_alignment_and_format_errors_write_nothing(self):
        for labels in [[["AH", 4800]], [["SIL", 4800]], [["K", 4801]],
                       [["K", 4800.0]], [["TH", -1], ["S", 4801]], [["M", True]]]:
            with self.subTest(labels=labels):
                self.fixture(labels)
                with self.assertRaises(ValueError):
                    fit.write_laws(self.folder, self.out)
                self.assertFalse(self.out.exists())
        self.fixture([["K", 4800]], rate=48000)
        with self.assertRaisesRegex(ValueError, "24 kHz"):
            fit.write_laws(self.folder, self.out)
        self.assertFalse(self.out.exists())

    def test_output_boundaries(self):
        self.out.write_text("do not replace")
        with self.assertRaises(FileExistsError):
            fit.write_laws(self.folder, self.out)
        self.assertEqual(self.out.read_text(), "do not replace")
        with self.assertRaisesRegex(ValueError, "laws.json"):
            fit.write_laws(self.folder, self.folder / "model.json")
        checkout = self.folder / "checkout"
        checkout.mkdir()
        (checkout / ".git").write_text("gitdir: /elsewhere")
        link = self.folder / "alias"
        link.symlink_to(checkout, target_is_directory=True)
        with self.assertRaisesRegex(ValueError, "outside Git"):
            fit.write_laws(self.folder, link / self.out.name)
        self.assertFalse((checkout / self.out.name).exists())


if __name__ == "__main__":
    unittest.main()
