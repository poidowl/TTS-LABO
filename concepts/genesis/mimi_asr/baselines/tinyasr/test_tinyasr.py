"""Small public checks, no recordings, dictionaries or trained models."""

import io
import struct
import unittest

import numpy as np

from diagnostics import by_key, kana, noise, positions
from inventory import tzf7
from results import HERE, checked_rows, read_counts, read_csv, totals
from table_size import HEADER, MAGIC, decode, encode
from tables import transform


class MatrixTest(unittest.TestCase):
    def test_all_bits(self):
        rng = np.random.default_rng(0)
        for d in (1, 2, 9):
            numbers = rng.integers(0, 2**64 - 1, (4, d, d), dtype="<u8")
            numbers[:, 0, 0] = [0, 2**63, 0x7FF8000000000001, 1]
            if d > 1:
                numbers[0, 0, 1] = numbers[0, 1, 0]
            f = io.BytesIO()
            np.savez(f, before=np.arange(8), p=numbers.view("<f8"), after=np.ones(7))
            data = f.getvalue()
            self.assertEqual(decode(encode(data, "p.npy")), data)
            for name in ("large", "pairs"):
                self.assertEqual(
                    transform(transform(data, name, False), name, True), data
                )

    def test_bounds(self):
        for raw in (
            b"",
            HEADER.pack(MAGIC, 1, 1, 1) + bytes(8),
            struct.pack("<4sQII", b"????", 0, 1, 1) + bytes(8),
        ):
            with self.assertRaises(ValueError):
                decode(raw)
        f = io.BytesIO()
        np.savez(f, p=np.zeros((3, 2, 4)))
        with self.assertRaises(ValueError):
            encode(f.getvalue(), "p.npy")

    def test_sizes(self):
        sizes = read_csv(HERE / "table-sizes.csv")
        self.assertEqual(len({(r["model"], r["part"]) for r in sizes}), 14)
        for k, total in [
            ("MIMI", (58831026, 41896805, 31092947)),
            ("TinyASR", (45506269, 40700990, 40700990)),
        ]:
            files = [r for r in sizes if r["model"] == k]
            self.assertTrue(all(r["byte_identical"] == "1" for r in files))
            self.assertEqual(
                tuple(
                    sum(int(r[f]) for r in files)
                    for f in ("disk", "gzip9", "matrix_gzip9")
                ),
                total,
            )


class StorageTest(unittest.TestCase):
    def test_tzf7_padding_is_not_a_parameter(self):
        # Tiny synthetic file: a padded 2x3 int4 tensor plus 1 vocabulary entry.
        raw = bytearray(b"TZF7" + struct.pack("<III", 0, 0, 1))
        raw.extend(struct.pack("<HcBBIIBIB", 1, b"x", 1, 2, 2, 3, 4, 4, 1))
        raw.extend(bytes((-len(raw)) % 4))
        raw.extend(bytes(4 + 2 * 2))
        raw.extend(struct.pack("<IHc", 1, 1, b"z"))
        self.assertEqual(tzf7(bytes(raw)), ({"int4": 6}, 1))
        for broken in (raw[:-1], raw + b"x"):
            with self.assertRaises(ValueError):
                tzf7(bytes(broken))

    def test_resource_clips_match(self):
        rows = read_csv(HERE / "resources.csv")
        index = list(range(1, 317, 32))
        for m in ("R13", "ja-Kana"):
            sub = [r for r in rows if r["method"] == m]
            self.assertEqual([int(r["clip"]) for r in sub], index)
            self.assertEqual(sum(int(r["samples"]) for r in sub), 2027520)
            self.assertTrue(
                all(
                    min(int(r[k]) for k in ["ticks", "hz", "peak_kib"]) > 0 for r in sub
                )
            )
        self.assertEqual(
            [r["samples"] for r in rows[:10]], [r["samples"] for r in rows[10:]]
        )


class PairTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = checked_rows(read_counts(HERE / "edits.csv"))

    def test_fail_closed(self):
        r = self.rows[0]
        for rows in (
            self.rows[:-1],
            [r, *self.rows],
            [self.rows[1], r, *self.rows[2:]],
            [{**r, "hyp": r["hyp"] + 1}, *self.rows[1:]],
            [{**r, "I": -1}, *self.rows[1:]],
        ):
            with self.assertRaises(ValueError):
                checked_rows(rows)

    def test_published_anchor(self):
        r = self.rows[0]
        bad = {**r, "N": r["N"] + 1, "hyp": r["hyp"] + 1}
        with self.assertRaisesRegex(ValueError, "reference or prediction changed"):
            list(totals(checked_rows([bad, *self.rows[1:]])))

    def test_reference_pairing(self):
        data = by_key(self.rows)
        k = ("mixed", 3, "R13")
        data[k] = {**data[k], "N": 1}
        with self.assertRaisesRegex(ValueError, "unpaired noise"):
            list(noise(data))
        with self.assertRaises(ValueError):
            list(kana(data, read_csv(HERE / "script-switch.csv")[:-1]))
        k = ("script", 3, "ja")
        data[k] = {**data[k], "hyp": data[k]["hyp"] + 1}
        with self.assertRaisesRegex(ValueError, "hypotheses changed"):
            list(positions(data, read_csv(HERE / "pronunciation.csv")))

    def test_impossible_ties(self):
        pron = read_csv(HERE / "pronunciation.csv")
        pron[0]["tie"] = str(int(pron[0]["positions"]) + 1)
        with self.assertRaisesRegex(ValueError, "invalid hits"):
            list(positions(by_key(self.rows), pron))


if __name__ == "__main__":
    unittest.main()
