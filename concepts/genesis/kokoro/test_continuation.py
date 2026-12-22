"""Negative controls for the past-only voice experiment, using artificial data."""

import unittest

from continuation import KEYS, coefficient, fit, forecast, rows, summary


def example(values):
    events = [dict(group=i, lo=30 * i, hi=30 * i + 20) for i in range(len(values))]
    curves = dict(
        phrases=len(events),
        groups=[
            dict(group=i, difference=dict.fromkeys(KEYS, x)) for i, x in enumerate(values) if x is not None
        ],
    )
    return rows(events, curves)


class ForecastTest(unittest.TestCase):
    def test_minimum_absolute_error(self):
        self.assertEqual(coefficient([(0, 1)]), 0)
        self.assertEqual(coefficient([(2, -4)]), -1)
        self.assertEqual(coefficient([(1, 2)]), 1)
        for pairs in [[(-2, 1), (0, 5), (0.1, 10)], [(1, 0.1), (1, 0.6), (-0.2, 1.4)]]:

            def loss(a):
                return sum(abs(y - a * x) for x, y in pairs)

            best = loss(coefficient(pairs))
            for i in range(-100, 101):
                self.assertLessEqual(best, loss(i / 100) + 1e-12)

    def test_missing_phrase_restarts_all_methods(self):
        data = example([3, 2, None, -1, -2, 4])
        self.assertEqual([r["gap"] for r in data], [None, 100, None, 100, 100])
        model = fit(data, 100)
        log = forecast(data, model, False)
        self.assertEqual([r["origin"] for r in log], [0, 3, 3])
        self.assertEqual([r["prediction"]["last"]["level"] for r in log], [3, -1, -1])
        self.assertEqual([r["prediction"]["decay"]["height"] for r in log], [2.5, 0.5, 1.25])
        self.assertEqual(summary(log)["n"], 3)
        self.assertEqual(summary([]), dict(n=0))

    def test_predict_before_reading_current_movement(self):
        train = example([-2, -1, 0, 1, 2])
        m = fit(train, 100)
        x = example([2, 3, 4, 5])
        changed = example([2, 3, -400, 500])
        for reseed in (False, True):
            a, b = ([r["prediction"] for r in forecast(z, m, reseed)] for z in (x, changed))
            self.assertEqual(a[:2], b[:2])
            self.assertEqual(a == b, not reseed)

    def test_order_and_empty_training_rejected(self):
        with self.assertRaises(ValueError):
            rows([dict(group=1, lo=3, hi=9)], dict(phrases=1, groups=[]))
        with self.assertRaises(ValueError):
            rows([dict(group=0, lo=3, hi=9), dict(group=1, lo=7, hi=10)], dict(phrases=2, groups=[]))
        with self.assertRaises(ValueError):
            fit(example([4, None, 2]), 100)


if __name__ == "__main__":
    unittest.main()
