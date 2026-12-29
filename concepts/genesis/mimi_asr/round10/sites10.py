"""Propose alternative segment counts using only the first pass trace."""

VOWELS = frozenset("aiueo")
STOPS = frozenset(("k", "ky", "t", "ch", "ts", "s", "sh", "p", "py"))


def proposals(trace):
    """Four edits. The index addresses a segment including intervening pauses."""
    for i, (s, a, b) in enumerate(trace):
        prev = trace[i - 1][0] if i else "_"
        nxt = trace[i + 1][0] if i + 1 < len(trace) else "_"
        if s == "cl" and nxt in STOPS:
            yield "cl-", i
        if (
            s in STOPS
            and prev != "cl"
            and i > 0
            and (
                prev != "_"
                or (
                    i >= 2
                    and trace[i - 2][0] not in ("cl", "_")
                    and a - trace[i - 1][1] <= 28
                )
            )
        ):
            yield "cl+", i
        if s in VOWELS and prev != s:
            if nxt == s:
                yield "V-", i
            elif b - a >= 6:
                yield "V+", i
