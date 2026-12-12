"""Offline two-window test for relative timing of high-band air. See ARCH.md."""
import argparse
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read, write

from bass_fit import band, cuts, data, db, levels


def gains(high, core):
    """Estimate changes to 17 hop levels using a local energy approximation."""
    hp, cp = 10**(high/10), 10**(core/10)
    t = np.arange(17)*10
    d = np.zeros(17)
    gate = np.ones(17)
    gate[:2], gate[-2:] = [0, .5], [.5, 0]
    gate[high[1] < -70] = 0
    for _ in range(3):
        rows, rhs = [], []
        q = hp[1]*10**(d/10)
        for k in (0, 8):
            def centre(p):
                return p[k:]@t[k:]/p[k:].sum()
            target = centre(hp[0])-centre(cp[0])+centre(cp[1])
            g = np.zeros_like(d)
            g[k:] = q[k:]/q[k:].sum()
            # Linearize the centre and level responses to dB changes.
            rows.append(g*(t-centre(q))*np.log(10)/10)
            rhs.append(target-centre(q))
            rows.append(g*3)
            rhs.append(-3*db(q[k:].sum()/hp[1, k:].sum()))
        mat = np.array(rows)*gate
        step = mat.T@np.linalg.solve(mat@mat.T+.4*np.eye(len(rhs)), rhs)
        d = np.clip(d+step*gate, -5, 5)
    return d


def fit(m, pair, ends):
    core, high = [np.maximum(-85, np.stack([levels(y) for y in band(pair, bounds)]))
                  for bounds in [(250, 2000), (3500, 8000)]]
    out = m.copy()
    for i in ends:
        # Later boundaries take precedence in overlapping regions.
        s = slice(i-8, i+9)
        delta = np.rint(2*gains(high[:, s], core[:, s]))
        z = m[s, 48:51]
        out[s, 48:51] = np.where(z, np.clip(z+delta[:, None], 1, 255), 0)
    return out


def audit(y, ends):
    power = np.stack([np.mean(band(y, bounds)[:, :y.shape[1]//24*24]
                              .reshape(len(y), -1, 24)**2, axis=2)
                      for bounds in [(70, 240), (250, 2000), (3500, 8000)]])
    for start in (0, -80, -30):
        t = np.arange(start, 90)
        u = power[:, :, ends[:, None]*10+t]
        u /= np.maximum(u.sum(-1, keepdims=True), 1e-20)
        centre = u@(t+.5)
        print(start, 'to 90 ms, n =', len(ends))
        for j, name in [(0, 'low'), (2, 'high')]:
            lag = centre[j]-centre[1]
            err = abs(lag[1:]-lag[0])
            overlap = np.sqrt(u[j]*u[1]).sum(-1)
            print(name, 'median abs lag error ms', np.median(err, 1).round(3),
                  'improved', (err[1] < err[0]-1e-6).sum(),
                  'median abs overlap error',
                  np.median(abs(overlap[1:]-overlap[0]), 1).round(3))
            if 1961 in ends:
                print('19.61 s lag', lag[:, ends == 1961].ravel().round(3))


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    for key in ('wav', 'base_koe', 'input_koe', 'input_f32', 'output_koe'):
        p.add_argument(key, type=Path)
    p.add_argument('--audit', type=Path)
    p.add_argument('--listen', type=Path)
    args = p.parse_args()
    sr, pcm = read(args.wav)
    if sr != 24000 or pcm.ndim != 1 or pcm.dtype != np.int16:
        p.error('expected 24 kHz mono PCM16')
    buf = args.input_koe.read_bytes()
    if args.base_koe.read_bytes()[:16] != buf[:16] or int.from_bytes(buf[10:14], 'little') != len(pcm):
        p.error('duration or format mismatch')
    ends = cuts(data(args.base_koe))
    ends = ends[(ends+9)*240 <= len(pcm)]
    if not len(ends):
        p.error('no eligible boundaries')

    def load(path):
        y = np.fromfile(path, '<f4')
        if y.shape != pcm.shape or not np.isfinite(y).all():
            p.error('invalid replay')
        return y

    pair = np.stack([pcm/32768., load(args.input_f32)])
    result = buf[:16]+fit(data(args.input_koe), pair, ends).tobytes()
    if args.audit:
        if args.output_koe.read_bytes() != result:
            p.error('unexpected output KOE')
        y = np.vstack([pair, load(args.audit)])
        audit(y, ends)
        if args.listen:
            if len(pcm) < 2016*240:
                p.error('expected sample_all_talk for listening')
            x = y[:, 1896*240:2016*240].copy()
            w = np.linspace(0, 1, 360)
            x[:, :360] *= w
            x[:, -360:] *= w[::-1]
            x /= np.sqrt(np.mean(x*x, axis=1, keepdims=True))
            write(args.listen, sr, np.rint(np.pad(x, ((0, 0), (0, 7200))).ravel()
                                           *24000/abs(x).max()).astype('<i2'))
    else:
        with args.output_koe.open('xb') as file:
            file.write(result)
