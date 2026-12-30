"""Verify paired contexts and check that native controls cannot silently drift."""

import contextlib
import io
import unittest
from unittest.mock import patch

import audit18
import numpy as np


class ContextChecks(unittest.TestCase):
    def test_disjoint_noise(self):
        import floor18

        voice = np.linspace(-700, 700, 5607)
        x = floor18.parts(voice, 4)
        _, (a, b) = floor18.t.scenes17.scene(voice, 68)
        np.testing.assert_equal(x["outside"][a:b], x["quiet"][a:b])
        self.assertFalse(x["inside"][:a].any() or x["inside"][b:].any())
        self.assertTrue(x["outside"][:a].any() and x["outside"][b:].any())
        self.assertTrue(np.any(x["inside"][a:b] != x["quiet"][a:b]))
        np.testing.assert_equal(x["inside"] + x["outside"] - x["quiet"], x["floor"])

    def test_audit(self):
        with contextlib.redirect_stdout(io.StringIO()):
            a, v = audit18.audit(audit18.HERE / "results")
        self.assertEqual(len(a), 768)
        self.assertEqual(len(v), 256)

    def test_reject_native_drift(self):
        read = audit18.read

        def altered(path):
            rows = read(path)
            if path.name == "vad.csv":
                row = next(r for r in rows if r["group"] == r["method"])
                row["same_text_as_native"] = "0"
            return rows

        with (
            patch.object(audit18, "read", side_effect=altered),
            self.assertRaisesRegex(ValueError, "native output changed"),
        ):
            audit18.audit(audit18.HERE / "results")


if __name__ == "__main__":
    unittest.main()
