"""K22 experiment. Repack 24 kHz KEXP air into 12 bytes per frame."""
import argparse
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read, write

from air22 import pack, expand
from analysis import encode
from astra import decode
from experiment import level, spec


def compare(src, folder):
    raw = encode(src)
    folder.mkdir(parents=True, exist_ok=False)
    full = encode(src, 22, -115)
    small = pack(full)
    (folder / 'compact.k22').write_bytes(small)
    frames = np.frombuffer(raw, 'u1', offset=16).reshape(-1, 52)
    source = read(src)[1].astype(float) / 32768
    n = len(source) // 240 * 240
    if not n:
        raise ValueError("Need at least 10ms")
    voiced = frames[:n // 240, :2].sum(1) > 0
    db = level(source[:n])
    ref = spec(source[:n])
    masks = [(~voiced) & (db > -70) & (db < -48), (~voiced) & (db >= -48), voiced]
    valid = [mask[:, None] & (ref > -85) for mask in masks]
    print("frames", *(m.sum() for m in masks), "cells", *(m.sum() for m in valid))
    for name, data in [('v1', raw), ('deep', encode(src, 12, -115)),
                       ('both', encode(src, 24, -115)), ('full', full),
                       ('compact', expand(small))]:
        rows = np.frombuffer(data, 'u1', offset=16).reshape(len(frames), -1)
        np.testing.assert_array_equal(rows[:, :40], frames[:, :40])
        path = folder / (name + ('.koe' if name == 'v1' else '.kexp'))
        path.write_bytes(data)
        sr, y = decode(path)
        write(folder / (name + '.wav'), sr, y)
        if name == 'compact':
            np.testing.assert_array_equal(decode(folder / 'compact.k22')[1], y)
        err = abs(spec(y[:n].astype(float) / 32768) - ref)
        print(name, len(small if name == 'compact' else data),
              *(round(err[m].mean().item(), 3) if m.any() else 'NA' for m in valid), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    compare(args.source, args.output)
