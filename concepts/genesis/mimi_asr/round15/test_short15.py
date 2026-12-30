"""No recordings or trained tables needed."""

import unittest
from dataclasses import replace
from unittest.mock import patch

import numpy as np
import short15 as s
import trial15 as t
import verify15 as v

GOOD = s.Evidence("a", 1.0, 0.5, 0.37, 0.7, -65.0)


class ShortTest(unittest.TestCase):
    def test_signal(self):
        gen = np.random.default_rng(15)
        f = {
            "mel": gen.random((20, 32)),
            "shape": gen.normal(size=(20, 24)),
            "period": gen.random((20, 3)),
        }
        new = dict(
            f,
            mel=f["mel"] * gen.uniform(0.1, 4, (20, 1)),
            shape=f["shape"] + gen.uniform(-1, 1, (20, 1)),
        )
        self.assertEqual(s.channels(f).shape, (20, 31))
        np.testing.assert_allclose(s.channels(f), s.channels(new), rtol=1e-5, atol=1e-6)
        for bad in (
            dict(f, mel=-f["mel"]),
            dict(f, period=f["period"][:-1]),
            dict(f, shape=f["shape"] * np.nan),
        ):
            with self.assertRaises(ValueError):
                s.channels(bad)

    def test_require_all(self):
        self.assertTrue(s.eligible(GOOD))
        for k, val in {
            "best": "N",
            "margin": 0.99,
            "periodic": 0.49,
            "outside": 0.36,
            "agreement": 0.69,
            "peak_db": -65.01,
        }.items():
            self.assertFalse(s.eligible(replace(GOOD, **{k: val})))
        self.assertFalse(s.eligible(replace(GOOD, best="_")))

    def test_routing(self):
        with patch.object(s, "inspect", return_value=GOOD) as judge:
            for n in (9, 26, 300):
                self.assertIsNone(s.proposal({"db": np.zeros(n)}, "low", {}))
            for reason in ("pass", "steady", "retry", "tone"):
                self.assertIsNone(s.proposal({"db": np.zeros(15)}, reason, {}))
            base = [("s", 0, 11)]
            self.assertEqual(s.rescue({}, "low", base, {}), (base, None))
            judge.assert_not_called()
            for n in (10, 25):
                self.assertEqual(
                    s.rescue({"db": np.zeros(n)}, "low", [], {}), ([("a", 0, n)], GOOD)
                )

    def test_controls(self):
        stream = list(t.noise(122918))
        self.assertEqual(len(stream), 12 * len(t.CONTROL))
        for i, k, z in stream:
            self.assertEqual(k, t.CONTROL[i // 12])
            self.assertEqual(len(z), 160 * (10 + 5 * (i % 4)))
            self.assertEqual(z.dtype, np.int16)
            self.assertEqual(np.max(abs(z)), 0 if k == "silence" else 15000)

    def test_pairs(self):
        rows = []
        for i in range(102):
            for c in t.CONDITIONS:
                for m in t.METHODS:
                    r = dict.fromkeys(v.COUNTS, 0)
                    r.update(
                        group="a",
                        clip=i,
                        condition=c,
                        method=m,
                        trials=1,
                        low=1,
                        no_output=1,
                    )
                    if c == "alone":
                        r.update(short_enough=1, probe_correct=1, probe_vowel=1)
                        if m == "short":
                            r.update(
                                no_output=0,
                                mid_correct=1,
                                exact=1,
                                vowel_output=1,
                                emissions=1,
                            )
                    rows.append(r)
        self.assertEqual(len(v.verify(rows, True)), 408)
        for bad in (
            rows[:-1],
            rows + rows[:1],
            [dict(rows[0], low=0), *rows[1:]],
            [*rows[:1], dict(rows[1], exact=0), *rows[2:]],
        ):
            with self.assertRaises(ValueError):
                v.verify(bad, True)


if __name__ == "__main__":
    unittest.main()
