"""Self-contained DSP checks. Optional decoder tests require the R4 environment."""

import unittest
import numpy as np
import vane


class VaneTests(unittest.TestCase):
    def test_zero_and_flat(self):
        for x in (np.zeros((30, 32)), np.ones((30, 32))):
            self.assertTrue(np.isnan(vane.trajectory(x)).all())

    def test_pca_and_scale(self):
        a = np.random.default_rng(2026).random((50, 32))
        d, ok = vane.measure(a)
        for t in np.where(ok)[0]:
            x = a[t - 4 : t + 5]
            h = np.sqrt(x / x.sum(1)[:, None])
            lam = np.linalg.eigvalsh(np.cov(h.T))
            self.assertAlmostEqual(d[t], lam.sum() ** 2 / (lam @ lam), places=9)
        np.testing.assert_allclose(d, vane.measure(a * 0.023)[0])

    def test_missing_and_gap(self):
        x = np.random.default_rng(0).random((80, 32))
        r = [("n", 0, 23), ("a", 23, 37), ("m", 43, 54), ("a", 54, 78)]
        t = vane.fit([(x, r)])
        self.assertEqual(set(t["pairs"]), {"n|a", "m|a"})
        a = vane.evidence(
            vane.trajectory(x), vane.coefficients(t, ["n", "a", "m", "_"])
        )
        self.assertEqual(a.shape, (81, 4, 4))
        self.assertTrue(
            (a[0] == 0).all() and (a[:, :, -1] == 0).all() and (a[:, 1, 2] == 0).all()
        )

    def test_constrained_decode(self):
        from itertools import product
        import vane_decode
        from types import SimpleNamespace

        rng = np.random.default_rng(223)
        labels = ["a", "_", "n"]
        m = SimpleNamespace(
            labels=labels, transitions=rng.random((3, 3)), durations=rng.random((3, 3))
        )
        for n in [2, 3, 5]:
            c = rng.random((n, 3, 3))
            lm = rng.random((3, 3, 3))
            lm[:, 1, 1] = m.transitions[1, 1]
            adj = rng.normal(size=(n + 1, 3, 3))
            adj[:, 1, :] = 0
            adj[:, :, 1] = 0
            for gain in (0, 1.7):

                def visit(t, u, v, cost, path):
                    if t == n:
                        yield cost + lm[u, v, 1], path
                        return
                    for d, w in product(range(1, min(3, n - t) + 1), range(3)):
                        ac = sum(
                            c[ids, w, q].sum()
                            for q, ids in enumerate(
                                np.array_split(np.arange(t, t + d), 3)
                            )
                        )
                        inc = (
                            ac
                            + m.durations[d - 1, w]
                            + lm[u, v, w]
                            + gain * adj[t, v, w]
                        )
                        yield from visit(
                            t + d, v, w, cost + inc, path + [(labels[w], t, t + d)]
                        )

                wanted = min(visit(0, 1, 1, 0, []))[1]
                self.assertEqual(
                    wanted, vane_decode.decode(m, c, lm, 1, adj, gain, True)
                )


if __name__ == "__main__":
    unittest.main()
