"""Compare timing and level of the low-band tail. See BOUNCE.md."""
import argparse
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read, write
from scipy.signal import butter, sosfiltfilt


def metrics(b):
    # Hold the interval fixed across replays, even when the pitch mask changes.
    p = b[:, 1961*240:1970*240]**2
    energy = p.sum(1)
    if (energy <= 0).any():
        raise ValueError('empty tail')
    return np.column_stack([10*np.log10(p.mean(1)),
                            (p @ np.arange(p.shape[1]))/24/energy,
                            100*p[:, 1200:].sum(1)/energy])


def matched(b):
    # Move energy later by a smooth gain ramp, without changing zero crossings.
    # This is a diagnostic using the reference as an oracle.
    a, end = 1961*240, 1970*240
    t = np.arange(end-a)/24
    target = metrics(b)[0, 1]
    p = b[1, a:end]**2
    lo, hi = -8., 8.
    for _ in range(60):
        k = (lo+hi)/2
        w = np.exp(k*(t/90-.5))
        if np.average(t, weights=p*w*w) < target:
            lo = k
        else:
            hi = k
    w *= np.sqrt(p.sum()/(p @ (w*w)))
    gain = np.ones(b.shape[1])
    gain[a:end] = w
    taper = .5-.5*np.cos(np.linspace(0, np.pi, 240))
    gain[a-240:a] += taper*(w[0]-1)
    gain[end:end+240] += taper[::-1]*(w[-1]-1)
    result = np.vstack([b, b[1]*gain])
    m = metrics(result)
    np.testing.assert_allclose(m[2, 0], m[1, 0], atol=1e-6)
    np.testing.assert_allclose(m[2, 1], target, atol=1e-6)
    print('timing control', m.round(2))
    return result


def save(path, b):
    x = b[:, 1896*240:2016*240].copy()
    fade = np.linspace(0, 1, 360)
    x[:, :360] *= fade
    x[:, -360:] *= fade[::-1]
    y = np.pad(x, ((0, 0), (0, 7200))).ravel()
    write(path, 24000, np.rint(y*22000/abs(y).max()).astype('<i2'))


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('wav')
    p.add_argument('renders', nargs=4, type=Path, metavar='F32',
                   help='baseline, guard, carry, combined in that order')
    p.add_argument('--out', type=Path)
    args = p.parse_args()
    sr, pcm = read(args.wav)
    if sr != 24000 or pcm.ndim != 1 or pcm.dtype != np.int16 or len(pcm) < 2016*240:
        raise ValueError('expected sample_all_talk, mono 24 kHz PCM16')
    y = np.stack([pcm/32768.] + [np.fromfile(path, '<f4') for path in args.renders])
    if not np.isfinite(y).all():
        raise ValueError('non-finite input')
    for upper in (200, 240, 280):
        b = sosfiltfilt(butter(5, [70, upper], fs=sr, btype='bandpass', output='sos'), y)
        print(upper, 'dBFS / time centre ms / last 40 ms percent')
        print(metrics(b).round(2))
        if upper == 240 and args.out:
            args.out.mkdir(exist_ok=True, parents=True)
            save(args.out/'timing.wav', matched(b[[0, 2]]))
            save(args.out/'combined.wav', b[[0, 2, 4]])
