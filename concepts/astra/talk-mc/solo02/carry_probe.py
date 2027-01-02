"""Compare two KOE1 round trips at extended boundaries."""
import argparse
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfiltfilt

from balance_probe import raw, data, pitch, cuts


def compare(y, before, after, x, z):
    if not (len(y) == len(x) == len(z)) or before.shape != after.shape:
        raise ValueError('duration mismatch')
    f, g = pitch(before), pitch(after)
    assert np.array_equal(f[f > 0], g[f > 0])
    added = (g > 0) & (f == 0)
    starts = np.flatnonzero(added & ~np.roll(added, 1))
    assert set(starts) <= set(cuts(before))
    print('ends, extended, hops', len(cuts(before)), len(starts), added.sum())
    if not len(starts):
        return
    signals = np.stack([y/32768., x, z]).astype(float)
    bands = [sosfiltfilt(butter(4, limits, fs=24000, btype='bandpass', output='sos'),
                         signals) for limits in ([100, 1700], [3500, 8500])]
    rows = []
    for i in starts:
        j = i
        while j < len(f) and added[j]:
            j += 1
        s = slice(i*240, j*240)
        # Original last coded F0 defines a common search range. Choose lag on
        # the input only, and evaluate both outputs at that exact lag.
        w = bands[0][:, s]
        w = w-w.mean(1, keepdims=True)
        lag = np.arange(max(24, int(24000/f[i-1]*.7)), min(w.shape[1]//2, int(24000/f[i-1]*1.5)))
        p = np.column_stack([2*(w[:, k:]*w[:, :-k]).sum(1) /
                             ((w[:, k:]**2+w[:, :-k]**2).sum(1)+1e-15) for k in lag])
        r = p[:, p[0].argmax()]
        levels = np.array([10*np.log10(np.mean(b[:, s]**2, axis=1)+1e-15) for b in bands])
        rows.append(np.r_[r, (levels[:, 1:]-levels[:, :1]).ravel()])
        print(i/100, j-i, np.round(rows[-1], 2))
    a = np.array(rows)
    print('median r input/base/trial', np.median(a[:, :3], axis=0).round(3))
    err = abs(a[:, 1:3]-a[:, :1])
    print('median absolute error r, low dB, high dB (base/trial)',
          np.median(np.c_[err, abs(a[:, 3:])], axis=0).round(3))
    print('closer', np.sum(err[:, 1] < err[:, 0]))


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('wav')
    p.add_argument('prefixes', nargs=2, type=Path)
    args = p.parse_args()
    compare(raw(args.wav), *(data(a.with_suffix('.koe')) for a in args.prefixes),
            *(np.fromfile(a.with_suffix('.f32'), '<f4') for a in args.prefixes))
