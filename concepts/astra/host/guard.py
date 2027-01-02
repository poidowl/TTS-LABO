"""Check an isolated air-lane slip between aligned KOE1 v1 scores.

The two scores must have the same length, timing, harmonic and phase lanes.
A flag tests an engineering contract only. No decision implies audibility.
"""
import argparse
import json
from pathlib import Path
import struct

import numpy as np

HEADER = struct.Struct('<4sHIIH')


def read(path):
    data = Path(path).read_bytes()
    if len(data) < HEADER.size:
        raise ValueError('truncated header')
    magic, version, sr, n, hop = HEADER.unpack_from(data)
    if (magic, version, sr, hop) != (b'KOE1', 1, 24000, 240):
        raise ValueError('expected 24 kHz KOE1 v1 at 10 ms')
    if not n or len(data) != HEADER.size + 52 * ((n + hop - 1) // hop):
        raise ValueError('unexpected payload length')
    return n, np.frombuffer(data, 'u1', offset=HEADER.size).reshape(-1, 52)


def check(first, second):
    n, x = first
    m, y = second
    if n != m or x.shape != y.shape or not np.array_equal(x[:, :40], y[:, :40]):
        return dict(decision='hold', reason='changed context')
    a, b = x[:, 40:], y[:, 40:]
    changed = np.flatnonzero(np.any(a != b, axis=1))
    if not len(changed):
        return dict(decision='same')
    i, j = int(changed[0]), int(changed[-1]) + 1
    span = dict(first_frame=i, end_exclusive=j, changed_rows=len(changed))
    possible = []
    for delta in (-1, 1):
        if i + delta < 0 or j + delta > len(x):
            continue
        if np.array_equal(b[i:j], a[i + delta:j + delta]):
            possible.append(delta)
    if len(possible) != 1 or len(changed) < 3:
        return dict(**span, decision='hold', reason='not a unique contiguous slip')
    # Report which direction to move the candidate back towards the reference.
    return dict(**span, decision='delay' if possible[0] > 0 else 'advance')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('baseline')
    parser.add_argument('candidate')
    args = parser.parse_args()
    try:
        result = check(read(args.baseline), read(args.candidate))
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    print(json.dumps(result))
    return dict(same=0, advance=1, delay=1, hold=2)[result['decision']]


if __name__ == '__main__':
    raise SystemExit(main())
