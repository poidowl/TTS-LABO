"""Paired release controls. Run from Solo 02 with local executables."""
import argparse
from pathlib import Path
import subprocess
import tempfile

import numpy as np
from scipy.io.wavfile import read

from motion import N, features, score, split

ROOT = Path(__file__).resolve().parent


def blocks(x):
    return x[:len(x)//N*N].reshape(-1, N)


def raw(p):
    sr, x = read(p)
    if sr != 24000 or x.ndim != 1 or not np.isfinite(x).all():
        raise ValueError("expected finite 24 kHz mono WAV")
    return x.astype(float)


def level(x):
    return np.percentile(np.sqrt((blocks(x).reshape(-1, 240)**2).mean(1)), 95)


def partial(x):
    active, v = features(x)
    return active & (v[:, -1] < 9)


def flags(x, folds):
    active, v = features(x)
    rate = np.mean([score(t, v)[0] > c for t, c, _ in folds], axis=0)
    return active, rate


def controls(ref, replay, folds):
    # Identical masks and noise realizations for each matched pair.
    if len(ref) != len(replay):
        raise ValueError("reference and replay durations differ")
    rng = np.random.default_rng(9)
    totals = np.zeros((3, 3))
    for fold, other in zip(folds, np.array_split(blocks(replay), 5)):
        test = fold[-1]
        idx = partial(test)
        noise = rng.normal(size=test.shape)
        for i, amp in enumerate([0., 10**(-45/20), 10**(-35/20)]):
            totals[i, 0] += idx.sum()
            for j, signal in enumerate([test, other]):
                y = signal + amp*level(signal.ravel())*noise
                totals[i, j+1] += flags(y, [fold])[1][idx].sum()
    print('Matched partial blocks, human flags, WTW flags (clean, -45, -35 dB)')
    print(totals.astype(int))


def ends(m):
    voiced = m[:, :2].any(1)
    return [i for i in range(5, len(m)-2)
            if voiced[i-5:i].all() and not voiced[i:i+3].any()]


def check(base, trial):
    assert base.shape == trial.shape
    assert np.array_equal(base[:, :4], trial[:, :4])
    assert np.array_equal(base[:, 32:], trial[:, 32:])
    eligible = np.zeros(len(base), bool)
    for i in ends(base):
        start = i-5
        while start > max(0,i-8) and base[start-1,:2].any():
            start -= 1
        eligible[start:i] = True
    eligible &= base[:, :2].any(1)
    assert np.array_equal(base[~eligible], trial[~eligible])


def generate(exe, line, rate, tmp):
    subprocess.run([exe, line, tmp/'out', str(rate)], check=True)
    m = np.fromfile(tmp/'out.koe', dtype='u1', offset=16).reshape(-1, 52)
    x = raw(tmp/'out.wav')
    assert abs(x).max() < 32767
    return m, x



def robustness(pairs, folds):
    rng = np.random.default_rng(9)
    for shift, noise in [(0,0), (25,0), (50,0), (75,0), (0,-45), (0,-35)]:
        stats = []
        for x, y in pairs:
            idx = partial(blocks(x[24*shift:]))
            background = rng.normal(size=len(x))*level(x)*10**(noise/20) if noise else 0
            a, b = [flags(blocks((z+background)[24*shift:]), folds)[1][idx].sum() for z in (x, y)]
            stats.append([idx.sum(), a, b])
        n, a, b = np.sum(stats, axis=0)
        print(shift, noise or 'clean', int(n), round(100*a/n, 2), round(100*b/n, 2))


def report(folds, lines, modes, rate, tmp):
    baseline = [generate(ROOT/'edge', text, rate, tmp) for text in lines]
    for mode in modes:
        rows, runs, shifts, pairs = [], [], [], []
        for text, (original, x) in zip(lines, baseline):
            m, y = (original, x) if mode == 'edge' else generate(ROOT/mode, text, rate, tmp)
            if mode == "both" and len(modes)==2:
                pairs.append((x,y))
            check(original, m)
            assert len(x) == len(y)
            idx = partial(blocks(x))
            active, alarm = flags(blocks(y), folds)
            rows.append((idx.sum(), alarm[idx].sum(), active.sum(), alarm[active].sum()))
            shifts.append(abs(10*np.log10(np.sum(y*y)/np.sum(x*x))))
            scale = level(y)
            runs.extend(y[(i-8)*240:(i+2)*240]/scale for i in ends(original) if i >= 8)
        n, hit, total, all_hits = np.sum(rows, axis=0)
        _, v = features(np.array(runs))
        metrics = [100*hit/n, 100*all_hits/total, len(v), 100*np.mean(v[:,1] > 17),
                   100*np.mean(v[:,5] < .2), *np.median(v[:, [1,3,5]], axis=0), max(shifts)]
        print(rate, mode, int(n), np.round(metrics, 3), flush=True)
        if mode == 'edge':
            old = np.array(rows)[:,1]
        if mode == 'both':
            diff = np.array(rows)[:,1] - old
            print('fewer/same/more', np.sum(diff < -1e-6), np.sum(abs(diff) <= 1e-6),
                  np.sum(diff > 1e-6))


        if pairs:
            print('shift_ms noise_dB n edge% both%')
            robustness(pairs, folds)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('reference', type=Path)
    parser.add_argument('--replay', type=Path, help='raw float32 from replay.rs')
    args = parser.parse_args()
    ref = raw(args.reference)
    folds = list(split(blocks(ref)))
    if args.replay:
        controls(ref, np.fromfile(args.replay, '<f4').astype(float), folds)
    with tempfile.TemporaryDirectory() as tmp:
        for file, modes in [('fresh.txt', ['edge','fade','move','both']),
                            ('check.txt', ['edge','both'])]:
            lines = (ROOT/file).read_text().splitlines()
            print(file, 'rate mode partial_n [partial% all% ends fast% straight% fall rank turn max_RMS_dB]')
            for rate in (0.65, 1., 1.6):
                report(folds, lines, modes, rate, Path(tmp))
