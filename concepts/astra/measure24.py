import sys
from pathlib import Path
import numpy as np
from scipy.io.wavfile import read
from experiment import spec, level


def measure(src, directory):
    root = Path(directory)
    data = (root / 'compact.k22').read_bytes()
    rows = np.frombuffer(data, 'u1', offset=16).reshape(-1, 52)
    x = read(src)[1].astype(float) / 32768
    n = len(x) // 240 * 240
    v = rows[:n//240, :2].sum(1) > 0
    db = level(x[:n])
    ref = spec(x[:n])
    masks = [(~v) & (db > -70) & (db < -48), (~v) & (db >= -48), v]
    valid = [m[:, None] & (ref > -85) for m in masks]
    pairs = valid[-1][1:] & valid[-1][:-1]
    print('cells', *(m.sum() for m in valid), pairs.sum())
    for name in ('compact', 'mag', 'phase'):
        y = read(root / (name + '.wav'))[1].astype(float) / 32768
        assert len(x) == len(y)
        diff = spec(y[:n]) - ref
        print(name, *(round(float(np.mean(abs(d))), 4) if d.size else None
                      for d in [*(diff[m] for m in valid), np.diff(diff, axis=0)[pairs]]))


if __name__ == '__main__':
    measure(*sys.argv[1:])
