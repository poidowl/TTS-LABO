"""Synthetic controls. A quiet component can hide an otherwise active field."""
from pathlib import Path
import tempfile
import unittest

import numpy as np

import lanes
from guard import read, HEADER


def fixture(air, voiced):
    n = 24 * 240 + 71
    x = np.zeros(((n + 239) // 240, 52), 'u1')
    x[:, 2] = 128
    x[:, 3] = np.arange(len(x)) + 8
    if voiced:
        x[:, 1] = 40  # 320 Hz
        x[:, 4:32] = np.linspace(134, 56, 28)
        x[:, 32:40] = 128
    if air:
        x[:, 40:] = 64
    return HEADER.pack(b'KOE1', 1, 24000, n, 240) + x.tobytes()


class LaneProbe(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / 'original.koe'
        self.path.write_bytes(fixture(True, True))

    def test_every_edit_is_one_lane_and_original_is_untouched(self):
        original = self.path.read_bytes()
        n, expected = read(self.path)

        def only_air(path):
            length, rows = read(path)
            self.assertEqual(length, n)
            edits = np.flatnonzero((rows != expected).any(axis=0)).tolist()
            self.assertIn(edits, [[], [2], [3]])
            return 24000, np.repeat(rows[:, 2], 240)[:n]

        result = lanes.probe(self.path, only_air)['fields']
        self.assertEqual(result['2']['constant'], 128)
        self.assertEqual(result['2']['rows_changed_by_reset'], 0)
        self.assertEqual(result['2']['samples_changed_0_vs_255'], n)
        self.assertEqual(result['3']['distinct'], 25)
        self.assertEqual(result['3']['rows_changed_by_reset'], 24)
        self.assertEqual(result['3']['samples_changed_0_vs_255'], 0)
        self.assertEqual(result['3']['samples_changed_by_reset'], 0)
        self.assertEqual(self.path.read_bytes(), original)

    def test_exact_output_of_lab_decoder(self):
        decoder = lanes.lab_decoder()
        for air, voiced in ((True, True), (True, False), (False, True), (False, False)):
            with self.subTest(air=air, voiced=voiced):
                self.path.write_bytes(fixture(air, voiced))
                f = lanes.probe(self.path, decoder)['fields']
                self.assertEqual(f['2']['rows_with_component_code'], 25 if air else 0)
                self.assertEqual(f['3']['reset_rows_with_component_code'], 24 if voiced else 0)
                self.assertEqual(f['2']['samples_changed_0_vs_255'] > 0, air)
                self.assertEqual(f['3']['samples_changed_0_vs_255'] > 0, voiced)
                self.assertEqual(f['3']['samples_changed_by_reset'] > 0, voiced)

    def test_no_response_at_endpoints_does_not_imply_no_reader(self):
        def nonmonotone(path):
            n, rows = read(path)
            return 24000, np.repeat((rows[:, 2] == 128).astype('i2'), 240)[:n]

        f = lanes.probe(self.path, nonmonotone)['fields']['2']
        self.assertEqual(f['samples_changed_0_vs_255'], 0)
        self.assertGreater(f['samples_changed_original_vs_0'], 0)

    def test_unstable_or_invalid_render_is_rejected(self):
        n, _ = read(self.path)
        ticks = iter(range(100))
        for render in (lambda p: (24000, np.full(n, next(ticks))),
                       lambda p: (24000, np.full(n, np.nan)),
                       lambda p: (24000, np.zeros(n - 1)),
                       lambda p: (48000, np.zeros(n))):
            with self.assertRaises(ValueError):
                lanes.probe(self.path, render)


if __name__ == '__main__':
    unittest.main()
