"""Check quadratic coordinates and posterior scores with independent arithmetic."""

import unittest

import numpy as np
from quadratic import evidence, fit, terms


class QuadraticTest(unittest.TestCase):
    def test_expansion(self):
        u = np.array([[2.0, -5.0, 0.0]])
        np.testing.assert_allclose(
            terms(u, 2), [[3, 2, -4, 0, 1.05, -2.8, 5.25]], rtol=1e-6
        )
        self.assertEqual(terms(np.zeros((2, 54))).shape, (2, 721))
        self.assertEqual(u[0, 1], -5.0)

    def test_scalar_reference(self):
        rng = np.random.default_rng(512)
        u = rng.normal(size=(13, 3)).astype("f")

        def draw(k):
            return {"W": rng.uniform(-1, 1, (7, k)), "lp": rng.normal(size=k), "d": 2}

        phase = draw(6)
        phone = draw(2)
        actual = evidence(u, phase, phone)
        for t, (x, y, z) in enumerate(u):
            h = [3, x, y, z, 0.35 * (x * x - 1), 0.35 * x * y, 0.35 * (y * y - 1)]

            def cost(p, j, h=h):
                return (
                    -sum(float(v) * w for v, w in zip(h, p["W"][:, j], strict=True))
                    - 0.8 * p["lp"][j]
                )

            for s in range(2):
                for m in range(3):
                    self.assertAlmostEqual(
                        actual[t, s, m],
                        0.85 * (cost(phase, 3 * s + m) + cost(phone, s)),
                        places=5,
                    )

    def test_counts_and_separation(self):
        rng = np.random.default_rng(484)
        y = np.tile([0, 1], 64)
        u = np.column_stack((y * 2 - 1, rng.normal(size=len(y)) * 0.1))
        with self.assertRaises(ValueError):
            fit(u, y, 3, 2, 2, 16)
        q = fit(u, y, 2, 2, 10, 16)
        v = np.array([[2.0, 0.1], [-2.0, 0.3]])
        np.testing.assert_equal((terms(v, 2) @ q["W"] + q["lp"]).argmax(1), [1, 0])
        np.testing.assert_allclose(np.exp(q["lp"]).sum(), 1.0, atol=1e-6)


if __name__ == "__main__":
    unittest.main()
