"""Offline harmonic-gap experiment on KOE1 v1. See GAP.md."""
import argparse
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read, write
from scipy.ndimage import gaussian_filter1d

from balance_probe import data, pitch

BANDS = [(0, 2000), (2000, 4000), (4000, 8000)]


def analyse(signals, f, cycles=8):
    # Require all five neighbouring pitch estimates to support a full window.
    if len(f) < 5:
        raise ValueError('too short')
    j = np.flatnonzero(np.lib.stride_tricks.sliding_window_view(f, 5).min(1) >= 170)+2
    clock = np.cumsum(np.interp(np.arange(signals.shape[1]), np.arange(len(f))*240+120, f)/24000)
    n = 128*cycles
    pos = clock[j[:, None]*240+120]+(np.arange(n)-n//2)/128
    loc = np.interp(pos, clock, np.arange(len(clock)))
    spectra = []
    for y in signals:
        x = np.interp(loc, np.arange(len(y)), y)
        spectra.append(abs(np.fft.rfft(x*np.hanning(n)))[:, :50*cycles]**2)
    p = np.stack(spectra)*(8/cycles)**2
    use = p[0, :, 6*cycles//8:60*cycles//8].sum(1) > 1
    if not use.any():
        raise ValueError('no qualifying voiced frames')
    return j[use], p[:, use]


def split(p, hz, lo, hi, cycles=8):
    bins = np.arange(p.shape[-1])
    freq = hz[:, None]*bins/cycles
    inside = (freq >= lo) & (freq < hi) & (bins >= .75*cycles)
    distance = abs((bins+cycles//2) % cycles-cycles//2)
    masks = (distance <= 1, distance >= cycles//2-1)
    return [10*np.log10((p*(inside & mask)).sum(-1)+1e-10) for mask in masks]


def grid(n, hi):
    return np.geomspace(70+1/.00437, hi+1/.00437, n)-1/.00437


def fit(m, signals, mode):
    f = pitch(m)
    j, p = analyse(signals, f)
    adj = np.zeros(m.shape)
    for lo, hi in BANDS:
        peak, gap = split(p, f[j], lo, hi)
        tone = np.clip(peak[0]-peak[1], -4, 6)
        air = np.clip(gap[0]-gap[1], -8, 4)
        for kind, start, centres, delta in [('tone', 4, grid(28, 10800), tone),
                                            ('air', 40, grid(12, 11000), air)]:
            if mode in ('both', kind):
                cols = start+np.flatnonzero((centres >= lo) & (centres < hi))
                adj[np.ix_(j, cols)] = delta[:, None]
    change = np.rint(2*gaussian_filter1d(adj, .65, axis=0))
    return np.where(m, np.clip(m+change, 1, 255), 0).astype('u1')


def report(signals, f):
    for cycles in (8, 6):
        j, p = analyse(signals, f, cycles)
        print(cycles, 'cycles, frames', len(j))
        for lo, hi in BANDS:
            peak, gap = split(p, f[j], lo, hi, cycles)
            print(lo, hi, 'Hz. median signed / absolute error, dB')
            for name, z in [('tone', peak), ('gap', gap), ('contrast', gap-peak)]:
                err = z[1:]-z[0]
                print(name, np.median(err, 1).round(2), np.median(abs(err), 1).round(2))


def listen(signals, path, start, length):
    i = round(start*24000)
    n = round(length*24000)
    if i < 0 or n < 720 or i+n > signals.shape[1]:
        raise ValueError('excerpt outside recording or too short')
    x = signals[:, i:i+n].copy()
    fade = np.linspace(0, 1, 360)
    x[:, :360] *= fade
    x[:, -360:] *= fade[::-1]
    level = np.sqrt(np.mean(x*x, 1))
    if level.min() < 1e-6:
        raise ValueError('silent excerpt')
    x /= level[:, None]
    pcm = np.rint(np.pad(x, ((0, 0), (0, 7200))).ravel()*23000/abs(x).max())
    write(path, 24000, pcm.astype('<i2'))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ('wav', 'koe', 'replay', 'output'):
        parser.add_argument(key, type=Path)
    parser.add_argument('--mode', choices=['both', 'tone', 'air'], default='both')
    parser.add_argument('--audit', type=Path)
    parser.add_argument('--listen', type=Path)
    parser.add_argument('--start', type=float, default=18.96)
    parser.add_argument('--length', type=float, default=1.2)
    args = parser.parse_args()
    sr, pcm = read(args.wav)
    if sr != 24000 or pcm.ndim != 1 or pcm.dtype != np.int16:
        parser.error('expected mono 24 kHz PCM16')
    m = data(args.koe)
    header = args.koe.read_bytes()[:16]
    if int.from_bytes(header[10:14], 'little') != len(pcm):
        parser.error('KOE duration mismatch')

    def load(path):
        y = np.fromfile(path, '<f4')
        if y.shape != pcm.shape or not np.isfinite(y).all():
            parser.error('invalid replay')
        return y

    pair = np.stack([pcm/32768., load(args.replay)])
    result = header+fit(m, pair, args.mode).tobytes()
    if args.audit:
        if args.output.read_bytes() != result:
            parser.error('unexpected KOE file')
        batch = np.vstack([pair, load(args.audit)])
        report(batch, pitch(m))
        if args.listen:
            listen(batch, args.listen, args.start, args.length)
    elif args.listen:
        parser.error('--listen requires --audit')
    else:
        with args.output.open('xb') as file:
            file.write(result)
