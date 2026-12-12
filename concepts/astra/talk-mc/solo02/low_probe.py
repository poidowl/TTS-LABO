"""Offline, level-matched low-band transplants. See LOW.md."""
import argparse
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read, write
from scipy.signal import firwin, fftconvolve

from balance_probe import data, pitch


def bands(y):
    frames = np.lib.stride_tricks.sliding_window_view(y, 960)[::240]
    return abs(np.fft.rfft(frames*np.hanning(960))/480)**2


def db(power):
    return 10*np.log10(np.maximum(power, 1e-20))


def measure(signals, f):
    p = [bands(x) for x in signals]
    hz = np.arange(481)*25
    low = np.lib.stride_tricks.sliding_window_view(f, 4)[:len(p[0])].min(1)
    v = (low > 0) & (p[0].sum(1) > 1e-5)
    selected = v & (low >= 250)
    if not selected.any():
        raise ValueError('no eligible high-pitch windows')
    mask = (hz >= 100) & (hz <= low[:, None]-100)
    print('voiced / sub-F0 windows', v.sum(), selected.sum())
    for a in p:
        total = a[v].sum(0)
        ratio = db(total[:24].sum()/total[24:].sum())
        sub = db((a*mask)[selected].sum()/a[selected].sum())
        print('low/high, sub/total, three band levels dB',
              np.round([ratio, sub, db(total[:24].sum()), db(total[24:140].sum()),
                        db(total[140:340].sum())], 3))


def lowpass(x):
    kernel = firwin(1201, 600, fs=24000, window=('kaiser', 8.6))
    return fftconvolve(np.pad(x, 600, mode='reflect'), kernel, mode='valid')


def rms(y):
    return np.sqrt(np.mean(y*y))


def clips(signals, centre, folder):
    y, x, sub = signals
    lo, hi = round(centre*24000)-15600, round(centre*24000)+13200
    if lo < 0 or hi > len(y):
        raise ValueError('clip outside recording')
    def cut(z):
        a = z[lo:hi].copy()
        fade = np.linspace(0, 1, 360)
        a[:360] *= fade
        a[-360:] *= fade[::-1]
        return a

    # Match broadband RMS before the exchange, then match comparison levels.
    scale = rms(cut(y))/rms(cut(x))
    x = x*scale
    difference = lowpass(x-y)
    a, b = y+difference, x-difference
    assert np.max(abs(a+b-x-y)) < 1e-10
    assert np.max(abs(difference[lo:hi] - (lowpass(x)-lowpass(y))[lo:hi])) < 1e-10
    for z in (y, x):
        power = bands(cut(z)).sum(0)
        print('550–650 Hz fraction %', round(100*power[22:26].sum()/power.sum(), 3))
    eq = x+(10**(-1.2/20)-1)*lowpass(x)
    parts = [cut(z) for z in (y, a, x, b, eq, sub)]
    parts = [z/rms(z) for z in parts]
    gain = 26000/max(abs(z).max() for z in parts)
    folder.mkdir(exist_ok=True, parents=True)
    for name, order in [('swap', [0, 1, 2, 3]), ('shelf', [2, 4, 5])]:
        output = np.concatenate([np.r_[parts[j]*gain, np.zeros(7200)] for j in order])
        path = folder/(name+'.wav')
        write(path, 24000, np.rint(output).astype('<i2'))
        rate, decoded = read(path)
        levels = [db(rms(z[:28800].astype(float))**2) for z in decoded.reshape(-1, 36000)]
        assert rate == 24000 and np.ptp(levels) < .01 and abs(decoded).max() <= 26000


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ['wav', 'koe', 'base', 'trial']:
        parser.add_argument(key, type=Path)
    parser.add_argument('--out', type=Path)
    parser.add_argument('--centre', type=float, default=19.61)
    args = parser.parse_args()
    rate, pcm = read(args.wav)
    if rate != 24000 or pcm.ndim != 1 or pcm.dtype != np.int16:
        raise ValueError('expected 24 kHz PCM16 mono')
    signals = [pcm/32768., np.fromfile(args.base, '<f4').astype(float),
               np.fromfile(args.trial, '<f4').astype(float)]
    if any(len(z) != len(pcm) or not np.isfinite(z).all() for z in signals):
        raise ValueError('replay mismatch')
    if int.from_bytes(args.koe.read_bytes()[10:14], 'little') != len(pcm):
        raise ValueError('KOE duration mismatch')
    measure(signals, pitch(data(args.koe)))
    if args.out:
        clips(signals, args.centre, args.out)
