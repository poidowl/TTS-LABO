"""TRAINING ONLY. Measure the effect of one edit across *all* alignments.

A trace from one optimal path cannot tell whether a change matters. For
example, either 'o' in 'oo' can supply the 'o' in a reference of length one.
No reference, transcript or edit table is consumed by the speech reader.
"""

import numpy as np


def prefix(x, y):
    """Row i gives distances from x[:i] to every prefix of y."""
    rows = [list(range(len(y) + 1))]
    for i, a in enumerate(x, 1):
        prev = rows[-1]
        line = [i]
        for j, b in enumerate(y, 1):
            line.append(min(line[-1] + 1, prev[j] + 1, prev[j - 1] + (a != b)))
        rows.append(line)
    return np.array(rows, dtype=np.int32)


class Gains:
    """Improvement in unnormalised edit distance. Positive means fewer errors."""

    def __init__(self, ref, hyp):
        self.left = prefix(hyp, ref)
        self.right = prefix(hyp[::-1], ref[::-1])[::-1, ::-1]
        self.n = len(hyp)
        self.total = int(self.left[-1, -1])
        self.matches = {}
        for j, s in reversed(list(enumerate(ref))):
            self.matches.setdefault(s, []).append(j)

    def remove(self, i):
        if not 0 <= i < self.n:
            raise IndexError("missing phone")
        return self.total - int((self.left[i] + self.right[i + 1]).min())

    def put(self, i, s, *, replace=False):
        """Insert before i, or replace phone i. Include deletion of the new phone."""
        k = i + int(replace)
        if i < 0 or k > self.n:
            raise IndexError("missing site")
        left, right = self.left[i], self.right[k]
        cost = int((left + right).min()) + 1
        if len(left) > 1:
            sub = left[:-1] + right[1:]
            cost = min(cost, int(sub.min()) + 1)
            for j in self.matches.get(s, ()):
                cost = min(cost, int(sub[j]))
        return self.total - cost


def labels(ref, trace):
    """One improvement label per potential edit, each relative to the same baseline."""
    from sites10 import proposals

    gaps = [0]
    hyp = []
    for s, _, _ in trace:
        if s != "_":
            hyp.append(s)
        gaps.append(len(hyp))
    scores = Gains(ref, hyp)
    for kind, i in proposals(trace):
        j = gaps[i]
        s = "cl" if kind == "cl+" else trace[i][0]
        delta = scores.remove(j) if kind.endswith("-") else scores.put(j, s)
        yield kind, i, delta
