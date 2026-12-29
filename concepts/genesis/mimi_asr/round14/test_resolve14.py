"""Counterexamples for the two distinct R14 interventions."""

import unittest
from collections import Counter

import context10
import numpy as np
from resolve14 import check, pause_support
from votes14 import recount


def rows_for(*examples):
    return [[(c, i, i + 1) for i, c in enumerate(word)] for word in examples]


class TrainingVotes(unittest.TestCase):
    def test_independent_rows(self):
        rows = rows_for(
            "aaaaaaaaa_", "aaaaaaaa_", "aaaaaa_", "a_a_a_a_", "iaiaiaiaiai_"
        )
        labels = ["_", "a", "i"]
        pack = context10.fit(rows, labels, 6, 2)
        votes = recount(rows, pack)
        check(votes, pack)
        a = labels.index("a")
        six = sum((a + 1) * 4**i for i in range(6))
        i = np.flatnonzero(pack["keys"] == six * 3 + a).item()
        self.assertEqual(pack["count"][i], 5)
        self.assertEqual(votes["count"][i], 2)
        # The history has a third source that stopped instead of continuing.
        j = np.flatnonzero(pack["keys"] == six * 3).item()
        self.assertEqual(votes["count"][j], 3)
        # Tiny direct enumeration of unique transitions, independent of scan.
        count = Counter()
        for row in rows:
            seen = set()
            tail = [0]
            for token, _, _ in row:
                q = labels.index(token)
                for depth in range(3, min(len(tail), 6) + 1):
                    code = 0
                    for h in tail[-depth:]:
                        code = 4 * code + h + 1
                    seen.add(code * 3 + q)
                tail = tail + [q] if q else [0]
            count.update(seen)
        for k, v in zip(votes["keys"], votes["count"], strict=True):
            self.assertEqual(v, count[k])
        changed = {**votes, "count": votes["count"].copy()}
        changed["count"][0] = 0
        with self.assertRaises(ValueError):
            check(changed, pack)
        with self.assertRaises(ValueError):
            check({**votes, "keys": votes["keys"][1:]}, pack)

    def test_distinct_mode_not_supported(self):
        examples = rows_for("aaa", "aaaaa")
        with self.assertRaises(ValueError):
            recount(examples, context10.fit(examples, ["_", "a"], 6, 2, True))


class PauseEvidence(unittest.TestCase):
    def test_only_silence_can_get_a_discount(self):
        q = np.arange(27, dtype="f").reshape(3, 3, 3)
        # At time zero pause leads by 2. At one it ties. At two it trails.
        delta = np.array([[1, -1, 2], [2, 1, 1], [-1, 1, 0]], "f")[:, :, None]
        cost = q + 12
        a = pause_support(q, cost, cost + delta, 1)
        np.testing.assert_array_equal(q[:, [0, 2]], a[:, [0, 2]])
        np.testing.assert_array_equal(q[1:], a[1:])
        np.testing.assert_allclose(a[0, 1], q[0, 1] - 1.4)
        self.assertFalse(np.shares_memory(a, q))
        with self.assertRaises(ValueError):
            pause_support(q, q, q, -1)
        with self.assertRaises(ValueError):
            pause_support(q, q[:1], q, 1)


if __name__ == "__main__":
    unittest.main()
