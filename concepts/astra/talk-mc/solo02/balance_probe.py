"""Release audit 04. See BALANCE.md. Local recordings only."""
import argparse
import tempfile
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfiltfilt

from order_probe import data, cuts, shape, continuity
from release_probe import ROOT, raw, generate, check, blocks, partial, flags, split


def pitch(m):
    return m[:, :2].copy().view('<u2').ravel()/32


def delta(y, f, ends):
    """Change in uncorrected H1-H2 over 8 hop centres, in dB."""
    t = np.arange(-240, 240)
    out = []
    for i in ends:
        j = np.arange(i-8, i)
        x = y[(240*j[:, None]+120+t).clip(0, len(y)-1)]*np.hanning(480)
        phase = (-2j*np.pi/24000)*f[j, None]*t
        a, b = [abs((x*np.exp(k*phase)).sum(1)) for k in (1, 2)]
        h = 20*np.log10((a+1e-9)/(b+1e-9))
        out.append(h[-2:].mean()-h[:2].mean())
    return np.array(out)


def aligned(y, ends):
    low = sosfiltfilt(butter(4, [100, 1700], fs=24000, btype='bandpass', output='sos'), y)
    p = np.r_[0, np.cumsum(low**2)]

    def db(t):
        return 10*np.log10(np.maximum(p[t+120]-p[t-120], 1e-14))

    for i in ends:
        j = i*240
        level = max(db(j+24*np.arange(-65, -24)))
        d = db(j+24*np.arange(-30, 31))-level
        cross = np.flatnonzero((d[:-1] > -15) & (d[1:] <= -15))+1
        if len(cross):
            stop = j+24*(cross[np.argmin(abs(cross-30))]-30)
            if stop >= 1920:
                yield y[stop-1920:stop]


def report(label, pairs):
    windows, values = [], []
    for y, m in pairs:
        ends = cuts(m)
        values.extend(delta(y, pitch(m), ends))
        windows.extend(aligned(y, ends))
    z = shape(np.array(windows))
    print(label, len(values), 'positive', np.sum(np.array(values) > 0),
          'dH p10/50/90', np.percentile(values, [10, 50, 90]).round(2),
          'aligned', len(z), 'C/step/chord', np.round([
              np.median(continuity(z)),
              np.median(np.linalg.norm(np.diff(z, axis=1), axis=2).mean(1)),
              np.median(np.linalg.norm(z[:, -1]-z[:, 0], axis=1))], 3))


def controls(y, m):
    ends, f = cuts(m), pitch(m)
    earlier = np.array([i for i in ends if i >= 16 and f[i-16:i].all()], dtype=int)
    print('paired early/end', len(earlier),
          [round(np.median(delta(y, f, earlier-k)), 2) for k in [8, 0]])
    change = delta(y, f, ends)
    for group in (ends[change <= 0], ends[change > 0]):
        loss = [10*np.log10((np.mean(y[j-1920:j-1440]**2)+1e-12) /
                            (np.mean(y[j-480:j]**2)+1e-12)) for j in group*240]
        if loss:
            print('level loss min/median/max', len(group),
                  np.percentile(loss, [0, 50, 100]).round(2))
    # Equal partials under the measured pitch and a common hop RMS envelope.
    centres = np.arange(len(f))*240+120
    rms = np.sqrt((np.pad(y, (0, len(f)*240-len(y))).reshape(-1, 240)**2).mean(1))
    t = np.arange(len(y))
    phase = np.cumsum(np.interp(t, centres, f))*2*np.pi/24000
    tone = np.interp(t, centres, rms)*(np.sin(phase)+np.sin(2*phase))
    print('equal partials', np.percentile(delta(tone, f, ends), [10, 50, 90]).round(2))
    # Independent position errors create opposed adjacent differences.
    rng = np.random.default_rng(327)
    straight = np.broadcast_to(np.arange(8)[None, :, None], (5000, 8, 10))
    print('mean C straight / noisy', [round(continuity(x).mean(), 3)
          for x in (straight, straight+10*rng.normal(size=straight.shape))])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ('wav', 'koe', 'base', 'trial'):
        parser.add_argument(key, type=Path)
    args = parser.parse_args()
    y, m = raw(args.wav), data(args.koe)
    if len(y) != int.from_bytes(args.koe.read_bytes()[10:14], 'little'):
        raise ValueError('duration mismatch')
    report('reference', [(y, m)])
    controls(y, m)
    folds = list(split(blocks(y)))
    lines = (ROOT/'boundary.txt').read_text(encoding='utf8').splitlines()
    with tempfile.TemporaryDirectory() as tmp:
        for rate in [0.85, 1., 1.15]:
            pairs = [[], []]
            counts = []
            for line in lines:
                (a, x), (b, z) = [generate(exe.resolve(), line, rate, Path(tmp))
                                  for exe in (args.base, args.trial)]
                check(a, b)
                idx = partial(blocks(x))
                counts.append([idx.sum(), *(flags(blocks(w), folds)[1][idx].sum()
                                            for w in (x, z))])
                pairs[0].append((x, a))
                pairs[1].append((z, b))
            n, u, v = np.sum(counts, axis=0)
            print(rate, 'base-mask flags %', int(n), np.round([100*u/n, 100*v/n], 2))
            for name, batch in zip(['base', 'trial'], pairs):
                report(name, batch)


if __name__ == '__main__':
    main()
