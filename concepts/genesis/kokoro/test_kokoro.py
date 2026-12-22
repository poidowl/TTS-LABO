"""Local identifiability of the measured contours. No speaker files required."""

import unittest

import numpy as np
from remainder import audit, broad, read, write
from scale import coordinates


class Remainder(unittest.TestCase):
    def test_every_direction(self):
        matrix = []
        for d in np.eye(26).reshape(26, 13, 2):
            out = write(d)
            matrix.append(list(out["wide"].values()) + out["fine_pitch"] + out["fine_level"])
            np.testing.assert_allclose(read(out), d, atol=3e-15)
            fine = d - broad(out["wide"])
            np.testing.assert_allclose(list(coordinates(fine).values()), 0, atol=3e-15)
        self.assertEqual(np.linalg.matrix_rank(matrix), 26)
        self.assertEqual(np.linalg.matrix_rank(np.array(matrix)[:, :4]), 4)

    def test_local_contrast_invisible_to_broad_contour(self):
        x = np.zeros((13, 2))
        x[3, :] = 1
        x[4, :] = -1
        out = audit(x)
        self.assertEqual(out["fine_max"], [1, 1])
        self.assertEqual(list(out["code"]["wide"].values()), [0] * 4)
        np.testing.assert_array_equal(read(out["code"]), x)

    def test_random_and_malformed(self):
        rng = np.random.default_rng(4310)
        for x in rng.normal(size=(200, 13, 2)):
            np.testing.assert_allclose(read(write(x)), x, atol=4e-15)
        for bad in [np.zeros((10, 2)), np.full((13, 2), np.nan)]:
            with self.assertRaises(ValueError):
                write(bad)
        msg = write(np.zeros((13, 2)))
        with self.assertRaises(ValueError):
            read(dict(msg, fine_pitch=[1]))
        with self.assertRaises(ValueError):
            read(dict(msg, fine_level=[float("inf")] * 12))


if __name__ == "__main__":
    unittest.main()
