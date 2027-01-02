"""Compare high frequency excess at positive to zero F0 transitions."""
import sys
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read
from scipy.signal import butter, sosfilt

from experiment import level, spec


def check(src, directory):
    root = Path(directory)
    rows = np.frombuffer((root / 'compact.k22').read_bytes(), 'u1', offset=16).reshape(-1, 52)
    x = read(src)[1].astype(float) / 32768
    n = len(x) // 240 * 240
    v = rows[:n//240, :2].any(axis=1)
    ends = np.flatnonzero(v[:-1] & ~v[1:]) + 1
    hp = butter(5, 3000, fs=24000, btype='high', output='sos')
    high = level(sosfilt(hp, x[:n]))
    ref = spec(x[:n])
    db = level(x[:n])
    masks = [(~v) & (db > -70) & (db < -48), (~v) & (db >= -48), v]
    print('boundaries', len(ends))
    for name in ('compact', 'phase', 'soft'):
        y = read(root / (name + '.wav'))[1].astype(float) / 32768
        assert len(y) == len(x)
        d = level(sosfilt(hp, y[:n])) - high
        err = abs(spec(y[:n]) - ref)
        print(name, 'above 6 dB', (d[ends] > 6).sum(), 'band errors',
              *(round(float(err[m[:, None] & (ref > -85)].mean()), 4)
                if (m[:, None] & (ref > -85)).any() else None for m in masks))
        top = ends[np.argsort(d[ends])[-6:]]
        print('time, excess dB', [(int(i)/100, round(float(d[i]), 1)) for i in top])


if __name__ == '__main__':
    check(*sys.argv[1:])
