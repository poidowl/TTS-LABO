"""Stress-test release direction against lag, window length and boundary choice."""
import argparse

import numpy as np

from balance_probe import raw, data, pitch, cuts, delta


def tracker(x):
    # Score a harmonic comb against halfway frequencies, independently of KOE.
    power = abs(np.fft.rfft((x-x.mean())*np.hanning(len(x)), 24000))**2
    hz = np.arange(100, 661)
    bins = hz[:, None]*np.arange(1, 9)
    peaks = power[bins]
    trough = (power[bins-hz[:, None]//2]+power[bins+hz[:, None]//2])/2
    score = np.sum(peaks**.5-trough**.5, axis=1)
    i = np.argmax(score)
    return hz[i], score[i]/max(np.sqrt(peaks[i]).sum(), 1e-12)


def measure(y, ends, f, ms):
    t = np.arange(-12*ms, 12*ms)
    j = ends[:, None]+np.array([-8, -7, -2, -1])
    s = y[(240*j[..., None]+120+t).clip(0, len(y)-1)]*np.hanning(len(t))
    phase = (-2j*np.pi/24000)*f[j, None]*t
    a, b, c = [20*np.log10(abs((s*np.exp(phase*k)).sum(-1))+1e-9)
               for k in (1, 2, 3)]
    return np.stack([a-b, b-c], axis=-1)


def change(z):
    return z[:, 2:].mean(1)-z[:, :2].mean(1)


def audit(y, m):
    f, ends = pitch(m), cuts(m)
    if not len(ends):
        raise ValueError('no qualifying endings')
    alt, strength = np.zeros_like(f), np.zeros_like(f)
    for i in ends:
        for j in range(i-8, i):
            centre = 240*j+120
            alt[j], strength[j] = tracker(y[max(0, centre-360):centre+360])
    def at(t):
        return t[ends[:, None]+np.array([-8, -7, -2, -1])]
    quality = at(strength).min(1)
    error = abs(12*np.log2(at(alt)/at(f))).max(1)
    h = measure(y, ends, f, 20)
    base, h23 = change(h).T
    np.testing.assert_allclose(base, delta(y, f, ends), atol=1e-6)
    tests = np.column_stack([change(measure(y, ends, a, w))[:, 0]
                             for a in [f, alt] for w in [16, 20, 30]])
    early = np.full(len(ends), np.nan)
    valid = (ends >= 9) & (f[np.maximum(0, ends-9)] > 0)
    early[valid] = change(measure(y, ends[valid]-1, f, 20))[:, 0]
    stable = (quality >= .55) & (error <= 1.)
    neg = base < 0
    print('N / agreement / stable negative / stable positive', len(ends), stable.sum(),
          sum(stable & (tests.max(1) < 0)), sum(stable & (tests.min(1) > 0)))
    print('seconds, six changes, early, min comb contrast, max semitones, H2-H3 change')
    for row in np.column_stack([ends/100, tests, early, quality, error, h23])[neg]:
        print(np.round(row, 2))
    keep = (tests.max(1) < 0) & (early < 0)
    print('same sign with earlier boundary', ends[keep]/100)
    for i in ends[keep]:
        j = i+np.array([-8, -7, -2, -1])
        x = y[(240*j[:, None]+120+np.arange(-240, 240)).clip(0, len(y)-1)]
        p = 20*np.log10(abs(np.fft.rfft(x*np.hanning(480), 6000))+1e-9)
        bins = f[j, None, None]*(np.arange(1, 4)[:, None]+np.linspace(-.25, .25, 81))/4
        a = p[np.arange(4)[:, None, None], np.rint(bins).astype(int)].max(-1)
        print(i/100, 'peak changes', (a[2:].mean(0)-a[:2].mean(0)).round(2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('wav')
    parser.add_argument('koe')
    args = parser.parse_args()
    audit(raw(args.wav), data(args.koe))
