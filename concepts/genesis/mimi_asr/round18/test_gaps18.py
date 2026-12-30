"""Fail on broken experiment pairs, not only on a wrong grand total."""

import contextlib
import io
import unittest
from unittest.mock import patch

import check_gaps18 as c


class Diagnostics(unittest.TestCase):
    folder = c.v.HERE / "results"

    def test_all(self):
        with contextlib.redirect_stdout(io.StringIO()):
            c.main(self.folder)

    def test_change_scene_output(self):
        read = c.v.read

        def wrong(path):
            rows = read(path)
            if path.name == "whole.csv":
                next(r for r in rows if r["group"] == "crop")["same_as_scene"] = "0"
            return rows

        with (
            patch.object(c.v, "read", side_effect=wrong),
            self.assertRaisesRegex(ValueError, "crop"),
        ):
            c.whole(self.folder)

    def test_reject_paired_drift(self):
        read = c.v.read

        def wrong(path):
            rows = read(path)
            if path.name == "search.csv":
                rows.pop()
            return rows

        with (
            patch.object(c.v, "read", side_effect=wrong),
            self.assertRaisesRegex(ValueError, "incomplete"),
            contextlib.redirect_stdout(io.StringIO()),
        ):
            c.search(self.folder, 47)
