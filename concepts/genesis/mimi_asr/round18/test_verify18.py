"""Recount from public counts. Also reject wrong denominators and invalid retries."""

import unittest

import verify18 as v


class Checks(unittest.TestCase):
    def setUp(self):
        self.rows = v.read(v.HERE / "results/rows.csv")

    def test_recount(self):
        counts = v.report(self.rows)
        self.assertEqual(
            [{k: str(x) for k, x in r.items()} for r in counts],
            v.read(v.HERE / "results/totals.csv"),
        )
        v.check_padding(v.HERE / "results", self.rows)

    def test_missing_pair(self):
        with self.assertRaisesRegex(ValueError, "missing"):
            v.validate(self.rows[:-1])
        with self.assertRaisesRegex(ValueError, "duplicate"):
            v.validate([*self.rows, self.rows[0]])

    def test_invalid_edits(self):
        self.rows[0]["E"] = "0"
        with self.assertRaisesRegex(ValueError, "edits"):
            v.validate(self.rows)

    def test_veto_bypass(self):
        for r in self.rows[:4]:
            r["guard"] = "no_speech_evidence"
        with self.assertRaisesRegex(ValueError, "veto"):
            v.validate(self.rows)

    def test_nonidentical_switch(self):
        for r in self.rows[:4]:
            r["decision"] = "decline"
        with self.assertRaisesRegex(ValueError, "switch"):
            v.validate(self.rows)


if __name__ == "__main__":
    unittest.main()
