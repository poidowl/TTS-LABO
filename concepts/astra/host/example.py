"""Generate an artificial guide and score for exercising the three passes."""
import argparse
from pathlib import Path
import struct

import numpy as np


def example(folder):
    folder.mkdir(parents=True, exist_ok=False)
    frames = 90
    n = 240 * frames
    t = (np.arange(n) + .5) / 24000
    f0 = 280 + 48 * np.sin(2 * np.pi * t)
    phase = np.cumsum(2 * np.pi * f0 / 24000)
    gate = np.clip(np.minimum(t - .10, .80 - t) / .05, 0, 1)
    harmonics = np.arange(1, 14)
    x = np.cos(phase[:, None] * harmonics) @ (0.15 / harmonics ** 1.6)
    x += .0015 * np.random.default_rng(42).normal(size=n)
    (gate * x).astype('<f4').tofile(folder / 'guide.f32')
    f0[60::120].astype('<f8').tofile(folder / 'pitch.f64')
    m = np.zeros((frames, 52), np.uint8)
    m[10:80, :2] = np.rint(f0[120::240][10:80] * 32).astype('<u2').view('u1').reshape(-1, 2)
    m[10:80, 2:4] = 128
    m[10:80, 4:32] = np.rint(np.linspace(143, 40, 28))
    m[10:80, 32:40] = 128
    header = struct.pack('<4sHIIH', b'KOE1', 1, 24000, n, 240)
    (folder / 'base.koe').write_bytes(header + m.tobytes())
    (folder / 'events.tsv').write_text('0.1\t0.1\t0.45\tCv\tNone\ta\tfalse\ttrue\tア\tfalse\n0.45\t0.51\t0.8\tCv\tOther\te\tfalse\tfalse\tネ\tfalse\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    example(parser.parse_args().output)
