"""Locate exact PCM changes on an explicit, common event timeline.

Timestamps and leading cuts are integer samples. Only leading cuts are
allowed. Supply the untrimmed length independently. No inferred alignment.
"""
import argparse
import json
from pathlib import Path
import wave

import numpy as np


def _count(n):
    return isinstance(n, (int, np.integer)) and not isinstance(n, (bool, np.bool_))


def _pcm(x):
    x = np.asarray(x)
    if x.ndim != 1 or x.dtype.kind != "i" or x.itemsize != 2 or not x.size:
        raise ValueError("expected nonempty mono int16 PCM")
    return x.astype(np.int32)


def compare(before, after, length, events, *, cuts=(0, 0)):
    """Measure nonoverlapping (name, first, end-exclusive) intervals.

    Unobserved samples are missing. A partly or entirely cut interval
    cannot establish an unchanged event. Stage clocks must match.
    """
    a, b = _pcm(before), _pcm(after)
    if not _count(length) or length <= 0 or len(cuts) != 2:
        raise ValueError("invalid original length or leading cuts")
    if any(not _count(c) or c < 0 or int(c) + n != length
           for c, n in zip(cuts, (len(a), len(b)))):
        raise ValueError("need the same untrimmed length and only leading cuts")
    start = int(max(cuts))
    delta = b[start-int(cuts[1]):] - a[start-int(cuts[0]):]
    covered = np.zeros(len(delta), dtype=bool)
    data = []
    previous = 0
    for name, left, right in events:
        if (not isinstance(name, str) or not name.strip()
                or not _count(left) or not _count(right)
                or not previous <= left < right <= length):
            raise ValueError("expected ordered disjoint named events in range")
        left, right = int(left), int(right)
        previous = right
        span = slice(max(0, left-start), max(0, right-start))
        covered[span] = True
        d = delta[span]
        changes = np.flatnonzero(d)
        data.append(dict(name=name, first=left, end=right, observed=len(d),
                         complete=len(d) == right-left, changed=len(changes),
                         first_change=int(changes[0]+span.start+start) if changes.size else None,
                         maximum=int(np.abs(d).max()) if d.size else None,
                         energy=int(np.sum(d.astype(np.int64)**2)) if d.size else None))
    return dict(start=start, compared=len(delta), changed=int(np.count_nonzero(delta)),
                outside=int(np.count_nonzero(delta[~covered])), events=data)


def pcm(path):
    with wave.open(str(path), "rb") as f:
        if (f.getframerate(), f.getnchannels(), f.getsampwidth()) != (24000, 1, 2):
            raise ValueError("expected a 24 kHz mono 16-bit PCM WAV")
        n = f.getnframes()
        data = f.readframes(n)
        if len(data) != 2*n:
            raise ValueError("truncated WAV")
        return np.frombuffer(data, "<i2")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("plan", type=Path)
    args = parser.parse_args()
    try:
        plan = json.loads(args.plan.read_text(encoding="utf-8"))
        result = compare(pcm(args.before), pcm(args.after), plan["length"],
                         plan["events"], cuts=plan["cuts"])
        print(json.dumps(result, ensure_ascii=False, indent=2))
    except (OSError, TypeError, ValueError, KeyError, EOFError, wave.Error) as exc:
        parser.error(str(exc))
