"""No recordings, learned weights or optional training imports needed."""

import hashlib
import sys
import tempfile
import unittest
from pathlib import Path

import hear

sys.path.insert(0, str(hear.ROOT / "round03"))


class PrivateReader(unittest.TestCase):
    def test_filters_control_weights(self):
        r3, work = Path("training"), Path("tables")
        new = hear.required(r3, work, "R12")
        self.assertEqual(len(new), 12)
        self.assertEqual(new["history"][0], work / "r11/history.npz")
        self.assertEqual(new["split"][0], work / "r12/split.npz")
        self.assertEqual(hear.required(r3, work, "R13"), new)
        self.assertEqual(hear.required(r3, work, "R16"), new)
        self.assertEqual(hear.required(r3, work, "R17"), new)
        self.assertEqual(hear.required(r3, work, "R18"), new)
        short = hear.required(r3, work, "R15")
        self.assertEqual(
            short.pop("short"), (work / "r15/short.npz", hear.frozen(15)["model"])
        )
        self.assertEqual(new, short)
        votes = hear.required(r3, work, "R14")
        self.assertEqual(votes["history"][0], work / "r14/votes.npz")
        self.assertNotEqual(votes["history"][1], new["history"][1])
        self.assertEqual({**votes, "history": new["history"]}, new)
        old = hear.required(r3, work, "R10")
        self.assertEqual(len(old), 10)
        self.assertEqual(old["history"][0], work / "r10/continuations.npz")
        self.assertTrue(all(len(digest) == 64 for _, digest in new.values()))
        with self.assertRaises(ValueError):
            hear.required(r3, work, "guess")

    def test_mismatch(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "sample"
            path.write_bytes(b"A")
            files = {"sample": (path, hashlib.sha256(b"A").hexdigest())}
            hear.checked(files)
            path.write_bytes(b"B")
            with self.assertRaises(ValueError):
                hear.checked(files)

    def test_pause_stops_pairing(self):
        trace = [("k", 0, 2), ("_", 2, 4), ("a", 4, 9)]
        record = hear.render(trace, "pass", "raw", "R12", True)
        self.assertEqual(record["phones"], ["k", "a"])
        self.assertEqual(record["kana"], "�あ")
        self.assertEqual(record["segments_10ms"], trace)
        out = hear.render([], "low", "raw", "R12", False)
        self.assertEqual(out["kana"], "")
        self.assertNotIn("segments_10ms", out)
        self.assertEqual(
            hear.render([("k", 0, 2), ("a", 2, 9)], "pass", "raw", "R10", False)[
                "kana"
            ],
            "か",
        )


if __name__ == "__main__":
    unittest.main()
