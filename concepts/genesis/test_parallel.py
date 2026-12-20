"""Run from concepts/genesis with python3 -B -m unittest test_parallel."""
from argparse import Namespace
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

from lab_rules import DEFAULT, ROLES, program, shade
from parallel import research


class BankFixture:
    np = np

    @staticmethod
    def unpack(data):
        return np.frombuffer(data, "u1", offset=16).reshape(-1, 132)

    @staticmethod
    def pilot_guide(line):
        return bytes(16 + 132 * 10)

    @staticmethod
    def rank(*args):
        return 0

    @staticmethod
    def compile_line(bank, line, trace, **kwargs):
        return BankFixture.pilot_guide(line), 1, 1

    @staticmethod
    def play(data):
        return 0.08 * np.sin(np.arange(4800) * 0.047)


class LabTest(unittest.TestCase):
    def test_expression_boundary(self):
        for key in ROLES:
            program(key, DEFAULT[key])
        for text in ["open('x')", "cut.real", "cut**5", "x", "[]", "abs(cut,1)"]:
            with self.assertRaises(ValueError):
                program("B", text)
        self.assertEqual(program("C", "100")(), 1.18)

    def test_identity(self):
        data = bytes(16) + np.random.default_rng(20).bytes(132*20)
        self.assertEqual(shade(BankFixture, data, program("D", "0"), program("E", "0")), data)

    def test_one_failure_and_mixed_trial(self):
        args = Namespace(text=["あ"], goal="test", model="mock", endpoint="", jobs=3, rounds=1)
        replies = {"D": {"expr": "1/0", "why": "<script>"}}
        line = [["あ", None, "a", 0, 0.1, 5, 0, 1]]
        with tempfile.TemporaryDirectory() as d, patch("lab_plan.request", return_value=replies):
            state = research(BankFixture, {}, [line], args, Path(d))
            self.assertEqual(len(state["results"]), 6)
            self.assertTrue(state["rounds"][0]["errors"][0].startswith("D:"))
            self.assertTrue((Path(d) / "1-mix/0.wav").exists())
            self.assertNotIn("<script>", (Path(d) / "index.html").read_text())


if __name__ == "__main__":
    unittest.main()
