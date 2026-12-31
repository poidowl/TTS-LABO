"""Bookkeeping for the eight-way ablation. Acoustic quality is measured separately."""
import unittest
from unittest.mock import patch

from coarticulation_parts import collect, errors


class PartsTest(unittest.TestCase):
    def setUp(self):
        self.items = [dict(id=f"{i // 2}_{i % 2}", mask=k, file=f"{i}-{k}.wav")
                      for i in range(16) for k in range(8)]

    def test_incomplete_or_reordered_inputs_fail(self):
        for rows in (self.items[1:], self.items[:-1], self.items[8:], self.items[::-1],
                     self.items + self.items[:1]):
            with self.subTest(size=len(rows)), self.assertRaises(ValueError):
                collect(rows, range(len(rows)))
        with self.assertRaises(ValueError):
            collect(self.items, range(127))

    def test_align_with_turn_and_condition(self):
        import json
        from pathlib import Path
        from unittest.mock import Mock
        folder = Path("wavs")
        prompts = [dict(id=str(i), lines=[dict(text="Good."), dict(text="Tea or coffee?")])
                   for i in range(8) for _ in range(5)]
        source = Mock()
        source.read_bytes.return_value = json.dumps(prompts).encode()

        def mock_judge(name, _):
            def transcribe(path):
                self.assertEqual(path.parent, folder)
                line, mask = map(int, path.stem.split("-"))
                if line % 2 == 0:
                    return "Good."
                return "Tea." if name == "v" and mask == 3 else "Tea or coffee?"
            return transcribe

        with patch("coarticulation_parts.load_asr", side_effect=mock_judge):
            result = errors(folder, self.items, source, ["vdir", "wdir"])
        self.assertEqual(sum(result["counts"].values()), 32)
        self.assertEqual(result["edits"]["v"]["7_1"][3], (0, 2, 0))
        self.assertEqual(result["edits"]["v"]["7_0"][3], (0, 0, 0))
        self.assertEqual(result["edits"]["w"]["7_1"][3], (0, 0, 0))
        self.assertEqual(result["edits"]["v"]["7_1"][7], (0, 0, 0))
