"""Synthetic timing and manifest checks. No recordings or voice model required."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from fit_mora import batches, times


class TimingTests(unittest.TestCase):
    def test_cumulative_boundaries_and_pause(self):
        rows = [["sil", 120], ["k", 241], ["a", 240], ["pau", 239], ["i", 360]]
        events = times({"n": 1200, "sample_rows": rows})
        self.assertEqual(
            [(e["symbol"], e["group"], e["lo"], e["hi"]) for e in events],
            [("k", 0, 0, 2), ("a", 0, 2, 3), ("i", 1, 4, 5)],
        )

    def test_legacy_seconds_match_exact_clock(self):
        rows = [["sil", 2], ["k", 4], ["a", 9]]
        self.assertEqual(
            times({"n": 3840, "rows": [[s, n * 256 / 24000] for s, n in rows]}),
            times({"n": 3840, "sample_rows": [[s, n * 256] for s, n in rows]}),
        )

    def test_reject_ambiguous_and_invalid_durations(self):
        for data in [
            {"n": 240, "rows": [], "sample_rows": [["a", 240]]},
            {"n": 240},
            {"n": 240, "sample_rows": [["a", 240.0]]},
            {"n": 240, "sample_rows": [["a", 239]]},
            {"n": 240, "sample_rows": [["sil", -1], ["a", 241]]},
            {"n": 256, "rows": [["a", float("nan")]]},
        ]:
            with self.subTest(data=data), self.assertRaises(ValueError):
                times(data)


class ManifestTests(unittest.TestCase):
    def test_input_must_be_unique_and_local(self):
        with TemporaryDirectory() as folder:
            root = Path(folder) / "input"
            root.mkdir()
            path = root / "groups.jsonl"
            for stem in (root / "one", root, root.parent / "outside"):
                for ext in (".wav", ".json"):
                    stem.with_suffix(ext).touch()
            path.write_text('["one"]\n')
            self.assertEqual(list(batches(path)), [[str(root / "one")]])
            for group in [["."], ["../outside"], ["one", "./one"], [], ["one"] * 13]:
                path.write_text(json.dumps(group))
                with self.subTest(group=group), self.assertRaises(ValueError):
                    list(batches(path))
            (root / "one.wav").unlink()
            (root / "one.wav").symlink_to(root.parent / "outside.wav")
            path.write_text('["one"]\n')
            with self.assertRaises(ValueError):
                list(batches(path))
