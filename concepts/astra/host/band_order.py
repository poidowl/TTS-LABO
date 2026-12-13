"""Can a single KOE1 timing byte recover opposite low/high orders in one row?"""
import argparse
import json
from pathlib import Path
import sys
import tempfile

import numpy as np
from scipy.io import wavfile

# Use the lab codecs in the parent of this directory.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
try:
    from air22 import pack
    from analysis import encode
    from astra import decode
    from edge24 import encode_edge, separate, split
    from harmonic import encode_h24
finally:
    sys.path.pop(0)


def pair(index):
    """Reverse two symmetric packets without changing a single absolute sample."""
    rng = np.random.default_rng(400 + index)
    t = np.arange(48) - 23.5
    w = .82 * np.cos(2 * np.pi * rng.uniform(.023, .048) * t)
    w += .12 * rng.standard_normal(len(t))
    packet = np.rint(3700 * np.hanning(48) * (w + w[::-1])).astype('<i2')
    x = np.zeros(240, dtype='<i2')
    x[36:84] = packet
    x[156:204] = packet * ([1, -1, -1, 1] * 12)
    return x, x[::-1].copy()


def shares(x):
    """First 5 ms as a fraction of 10 ms energy, independently in each band."""
    bands = np.stack(split(x.astype(float))).reshape(2, 2, 120)
    energy = (bands ** 2).mean(axis=2) + 1e-12
    return energy[:, 0] / energy.sum(axis=1)


def encode_all(wav, x):
    wavfile.write(wav, 24000, x)
    base = encode(wav)
    harmonic = encode_h24(wav, pack(encode(wav, 22, -115)))
    edge = encode_edge(wav, harmonic)
    if separate(edge)[0] != harmonic:
        raise ValueError("extra timing data changed the core")
    return base, harmonic, edge


def best_error(candidates, targets):
    """Use a separate oracle choice per target, but one byte for both bands."""
    errors = np.abs(np.asarray(candidates)[:, None, :] - targets)
    return errors.max(axis=2).min(axis=0)


def repack(raw, fractions):
    """In-memory alternative *row* only. Never emit a mislabeled KOE1 file."""
    row = raw[16:]
    if len(row) != 52 or row[:2] != b'\0\0':
        raise ValueError("one unvoiced row required")
    values = np.asarray(fractions)
    if values.shape != (2,) or not np.all((values >= 0) & (values <= 1)):
        raise ValueError("expected two fractions in [0,1]")
    lo, hi = np.rint(15 * values).astype(int)
    return row[:2] + bytes([(lo << 4) | hi]) + row[3:]


def redistribute(carrier, code):
    """A different reader. Conserve each band's energy before recombination."""
    ratios = np.array([code >> 4, code & 15]) / 15
    bands = np.stack(split(carrier.astype(float))).reshape(2, 2, 120)
    power = np.sum(bands ** 2, axis=2)
    if np.any(power <= 0):
        raise ValueError("test needs nonzero carrier energy in both halves")
    total = power.sum(axis=1, keepdims=True)
    gain = np.sqrt(np.stack([ratios, 1 - ratios], axis=1) * total / power)
    scaled = bands * gain[:, :, None]
    if not np.allclose(np.sum(scaled ** 2, axis=(1, 2)), total[:, 0], rtol=1e-10):
        raise ValueError("lost energy inside the redistributor")
    return scaled.sum(axis=0).ravel()


def trial(folder, index):
    x, y = pair(index)
    if not np.array_equal(abs(x), abs(y)) or np.array_equal(x, y):
        raise ValueError("fixture lost its magnitude lock")
    target = np.stack([shares(x), shares(y)])
    wav = folder / 'source.wav'
    v, h, ex = encode_all(wav, x)
    v2, h2, ey = encode_all(wav, y)
    if v != v2 or h != h2 or ex == ey or v[16:18] != b'\0\0' or h[16:18] != b'\0\0':
        raise ValueError(f"expected unvoiced collision in pair {index}")
    if not np.array_equal(separate(ex)[1], separate(ey)[1][::-1]):
        raise ValueError("opposite-order control changed the set of ceilings")

    def render(raw):
        path = folder / 'test.bin'
        path.write_bytes(raw)
        return decode(path)[1]

    def measure(raw):
        return shares(render(raw))

    def sweep(raw):
        # 16-byte header, two pitch bytes, then the shared timing byte.
        return best_error([measure(raw[:18] + bytes([i]) + raw[19:])
                           for i in range(256)], target)

    edge = np.stack([measure(ex), measure(ey)])
    # This is a new semantic contract for the same byte, on unvoiced
    # rows only. The decoder never sees the source or the target shares.
    a, b = (repack(v, fractions) for fractions in target)
    if (a[:2] + a[3:]) != (b[:2] + b[3:]) or a[2] == b[2]:
        raise ValueError("intervention did not isolate the timing byte")
    carrier = render(v[:16] + a[:2] + bytes([128]) + a[3:])

    def read_code(code):
        return shares(redistribute(carrier, code))

    split_order = np.stack([read_code(a[2]), read_code(b[2])])
    shared = best_error([read_code(i * 17) for i in range(16)], target)
    return dict(repacked_shared_best=shared,
                repacked_aligned=abs(split_order - target).max(axis=1),
                repacked_reversed=abs(split_order[::-1] - target).max(axis=1),
                koe1_best=sweep(v), h24_best=sweep(h),
                e24_aligned=abs(edge - target).max(axis=1),
                e24_reversed=abs(edge[::-1] - target).max(axis=1))


def run(count=32):
    if not 1 <= count <= 32:
        raise ValueError("choose 1 to 32 fixture pairs")
    with tempfile.TemporaryDirectory() as scratch:
        rows = [trial(Path(scratch), i) for i in range(count)]
    results = {}
    for field in rows[0]:
        errors = np.concatenate([row[field] for row in rows])
        results[field] = dict(within_20pp=int((errors <= .20).sum()),
                              median_error_pp=round(float(np.median(errors)) * 100, 3),
                              min_error_pp=round(float(errors.min()) * 100, 3),
                              max_error_pp=round(float(errors.max()) * 100, 3))
    return dict(colliding_pairs=count, targets=count * 2, results=results)


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--pairs', type=int, default=32)
    try:
        print(json.dumps(run(p.parse_args().pairs), indent=2))
    except (OSError, ValueError) as err:
        p.error(str(err))
