"""Audit unvoiced air spill in two matched KOE1 replays. See WIND.md."""
import argparse
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read, write
from scipy.signal import butter, sosfiltfilt

from balance_probe import data, pitch
from low_probe import db, rms


def compare(y, x, z, m, trial, out):
    if not (len(y) == len(x) == len(z)) or m.shape != trial.shape:
        raise ValueError('duration mismatch')
    f = pitch(m)
    changed = np.any(m != trial, axis=1)
    assert not np.any(f[changed])
    assert np.array_equal(np.delete(m, 41, axis=1), np.delete(trial, 41, axis=1))
    assert np.all(trial[changed, 41] < m[changed, 41])
    assert np.all(trial[changed, 41] > 0)
    n = len(y)//240
    active = (f[:n] == 0) & (np.mean(y[:240*n].reshape(n, 240)**2, 1) > 1e-6)
    print('changed / eligible for scoring', changed.sum(), active.sum())
    signals = np.stack([y, x, z])
    for limits in ([70, 240], [250, 600], [3500, 8000]):
        b = sosfiltfilt(butter(5, limits, fs=24000, btype='bandpass', output='sos'), signals)
        levels = db(np.mean(b[:, :n*240].reshape(3, n, 240)**2, 2))[:, active]
        err = levels[1:]-levels[0]
        print(limits, 'median abs error', np.median(abs(err), 1).round(2),
              'signed p95', np.percentile(err, 95, axis=1).round(2))
        if out:
            if n < 2016:
                raise ValueError('excerpt requires sample_all_talk at original time base')
            print('19.61–19.70 s', db(np.mean(b[:, 1961*240:1970*240]**2, 1)).round(2))
            if limits[0] == 70:
                out.mkdir(parents=True, exist_ok=True)
                for name, batch in [('speech', signals), ('bass', b)]:
                    parts = batch[:, 1896*240:2016*240].copy()
                    if name == 'speech':
                        parts /= np.array([rms(a) for a in parts])[:, None]
                    fade = np.linspace(0, 1, 360)
                    parts[:, :360] *= fade
                    parts[:, -360:] *= fade[::-1]
                    audio = np.pad(parts, ((0, 0), (0, 7200))).ravel()
                    write(out/(name+'.wav'), 24000,
                          np.rint(audio*22000/abs(audio).max()).astype('<i2'))


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('wav')
    p.add_argument('prefixes', type=Path, nargs=2)
    p.add_argument('--out', type=Path, help='write sample_all_talk excerpts')
    args = p.parse_args()
    sr, pcm = read(args.wav)
    if sr != 24000 or pcm.ndim != 1 or pcm.dtype != np.int16:
        raise ValueError('expected 24 kHz mono PCM16')
    compare(pcm/32768., *(np.fromfile(k.with_suffix('.f32'), '<f4') for k in args.prefixes),
            *(data(k.with_suffix('.koe')) for k in args.prefixes), args.out)
