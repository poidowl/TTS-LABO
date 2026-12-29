"""Alignment failures which cannot be detected from aggregate PER alone."""

import unittest

from compare import OLD, existing, paired


class Pairs(unittest.TestCase):
    def test_reject(self):
        records = list(existing())
        self.assertEqual(len(records), 192)
        paired(records, OLD)
        with self.assertRaises(ValueError):
            paired(records[:-1], OLD)
        with self.assertRaises(ValueError):
            paired([records[0], *records], OLD)
        for patch in (
            {"length": "1234"},
            {"D": "-1"},
            {"errors": "333"},
            {"method": "R10"},
            {"clip": "25"},
            {"group": "test"},
        ):
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                paired([{**records[0], **patch}, *records[1:]], OLD)


if __name__ == "__main__":
    unittest.main()
