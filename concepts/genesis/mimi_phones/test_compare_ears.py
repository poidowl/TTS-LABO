"""Exercise the offline comparison through its public module entry point."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from .compare_ears import score_record
from .test_mimi_phones import _build_toy_corpus


class CompareEarsTest(unittest.TestCase):
    def test_cli(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            train, heldout = _build_toy_corpus(root)
            records = [json.loads(line) for line in train.read_text().splitlines()]
            first, second = [json.loads(line) for line in heldout.read_text().splitlines()]
            first["speaker_id"] = "spk4"
            paths = []
            for index, group in enumerate([records[:3], records[3:], [second], [first]]):
                path = root / f"group-{index}.jsonl"
                path.write_text("".join(json.dumps(rec) + "\n" for rec in group), encoding="utf-8")
                paths.append(str(path))
            report = root / "report.json"
            completed = subprocess.run(
                [sys.executable, "-B", "-m", "mimi_phones.compare_ears", "--train", *paths[:3],
                 "--heldout", paths[3], "--out", str(report)],
                cwd=Path(__file__).resolve().parents[1], capture_output=True, text=True, check=False,
            )
            self.assertEqual(completed.returncode, 0, completed.stderr)
            summary = json.loads(completed.stdout)
            self.assertEqual(summary, json.loads(report.read_text(encoding="utf-8"))["summary"])
            self.assertEqual(summary["train_recordings"], [3, 2, 1])
            self.assertEqual(summary["heldout_recordings"], 1)
            for result in [*summary["solo"], summary["majority"]]:
                self.assertEqual(result["total"], 5)
                self.assertEqual(result["correct"] + result["wrong"] + result["withheld"], 5)

    def test_vote_outcomes(self):
        record = dict(recording_id="r", phones=[
            dict(symbol="a", start_sample=i, end_sample=i + 10) for i in range(0, 40, 10)
        ])
        evidence = [
            dict(run_info=dict(total_wav_samples=40), segments=[
                dict(symbol=label, status="known" if label is not None else "uncertain",
                     start_sample=index * 10, end_sample=(index + 1) * 10)
                for index, label in enumerate(labels)
            ])
            for labels in [("a", "a", "i", None), ("a", "i", "i", None), (None, "u", "i", None)]
        ]
        rows = score_record(record, evidence)
        self.assertEqual([row["majority"] for row in rows], ["a", None, "i", None])
        self.assertEqual([row["split"] for row in rows], [True, True, False, False])
        self.assertEqual([row["unanimous_wrong"] for row in rows], [False, False, True, False])
