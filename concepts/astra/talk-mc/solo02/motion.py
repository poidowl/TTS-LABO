"""Offline audit of 24 kHz mono speech. NumPy + SciPy. No model weights."""
import argparse
import csv
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read

N = 2400  # Disjoint 100 ms blocks. No windows across holdout boundaries.
NAMES = "rise fall overlap rank rank_change turn bend active_frames".split()


def load(path):
    sr, x = read(path)
    if sr != 24000 or x.ndim != 1 or not np.isfinite(x).all():
        raise ValueError("expected finite 24 kHz mono WAV")
    return x[:len(x)//N*N].astype(float).reshape(-1, N)


def features(blocks):
    # Nine Hann windows, 20 ms wide, 10 ms apart. Clip-relative level.
    x = np.lib.stride_tricks.sliding_window_view(blocks, 480, axis=1)[:, ::240]
    power = abs(np.fft.rfft(x * np.hanning(480), n=1024))**2
    hz = np.fft.rfftfreq(1024, 1/24000)
    bands = np.searchsorted(hz, [90, 220, 350, 500, 750, 1050, 1500, 2100,
                                 3000, 4100, 5500, 7500, 10800])
    p = np.add.reduceat(power, bands, axis=-1)[..., :-1]
    total = p.sum(-1)
    ref = np.percentile(total, 95)
    if ref <= 0:
        raise ValueError("insufficient active signal")
    active = total.max(1) > ref * 0.003
    # Peak normalized autocorrelation over roughly 100–500 Hz.
    ac = np.fft.irfft(power)[..., :241]
    periodic = ac[..., 48:].max(-1).clip(0) / (ac[..., 0] + ref*1e-8)
    tone = p[..., :7].sum(-1) / ref * periodic
    hiss = p[..., 9:].sum(-1) / ref
    db = 10*np.log10(tone + 1e-4)
    speed = np.diff(db, axis=1)
    overlap = np.sqrt(tone*hiss).mean(1)
    # Participation ratio of uncentred velocity Gram matrices.
    v = np.diff((p/ref + 1e-6)**0.3, axis=1)
    def rank(u):
        g = u @ u.transpose(0, 2, 1)
        return np.trace(g, axis1=1, axis2=2)**2 / ((g*g).sum((1, 2))+1e-18)
    mag = np.linalg.norm(v, axis=2)
    cosine = (v[:, 1:]*v[:, :-1]).sum(2)/(mag[:, 1:]*mag[:, :-1]+1e-12)
    weight = np.minimum(mag[:, 1:], mag[:, :-1])
    turn = ((1-cosine)*weight).sum(1)/(weight.sum(1)+1e-12)
    bend = np.linalg.norm(np.diff(v, axis=1), axis=2).max(1)
    return active, np.column_stack([speed.max(1), -speed.min(1), overlap, rank(v),
                                    abs(rank(v[:, :4])-rank(v[:, 4:])), turn, bend, (total > ref*0.003).sum(1)])


def score(train, x):
    # Distance outside a robust central interval, separately for each tail.
    train, x = train[:, :-1], x[:, :-1]
    lo, mid, hi = np.percentile(train, [10, 50, 90], axis=0)
    z = np.maximum((x-mid)/(hi-mid+1e-12), (mid-x)/(mid-lo+1e-12))
    return z.max(1), z.argmax(1)


def split(blocks):
    if len(blocks) < 100:
        raise ValueError("need at least ten seconds of reference audio")
    folds = np.array_split(blocks, 5)
    for i in range(5):
        test, cal, *fit = folds[i:] + folds[:i]
        keep, x = features(np.vstack(fit))
        train = x[keep]
        keep, x = features(cal)
        if min(len(train), keep.sum()) < 15:
            raise ValueError("too few active blocks in the reference split")
        cutoff = np.quantile(score(train, x[keep])[0], .95, method="higher")
        yield train, cutoff, test


def audit(ref, clips, out):
    rows = []
    for fold, (train, cutoff, test) in enumerate(split(ref)):
        # Artificial stress test. Zero the middle 20 ms in every held-out block.
        gap = test.copy()
        gap[:, 960:1440] = 0
        for name, items in dict(human=[test], gap=[gap], **clips).items():
            for line, blocks in enumerate(items):
                keep, x = blocks if isinstance(blocks, tuple) else features(blocks)
                if name == 'gap':
                    keep = features(test)[0]
                s, axis = score(train, x)
                for j in np.flatnonzero(keep):
                    rows.append((fold, name, line, (j + (sum(map(len, np.array_split(ref,5)[:fold])) if name in ('human','gap') else 0))*100, s[j]/cutoff, NAMES[axis[j]], *x[j]))
    with open(out, 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(['fold', 'source', 'line', 'ms', 'ratio', 'axis', *NAMES])
        w.writerows(rows)
    for name in dict.fromkeys(r[1] for r in rows):
        sample = [r for r in rows if r[1] == name]
        rates = [np.mean([r[4]>1 for r in sample if r[0]==i]) for i in range(5)]
        print(name, 'flagged % by fold', np.round(np.array(rates)*100, 2),
              'counts', sum(r[4]>1 for r in sample), len(sample))


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('reference', type=Path)
    ap.add_argument('engines', nargs='+', type=Path)
    ap.add_argument('--out', default='motion.csv')
    args = ap.parse_args()
    texts = Path(__file__).with_name('lines.txt').read_text().splitlines()
    texts += ['あした、すきな、けしきを、みにいこう。', 'さ、し、す、せ、そ。']
    clips = {}
    with tempfile.TemporaryDirectory() as tmp:
        for exe in args.engines:
            if exe.name in {'human', 'gap'} or exe.name in clips:
                ap.error('use unique executable names other than human and gap')
            clips[exe.name] = []
            for text in texts:
                subprocess.run([exe.resolve(), text, str(Path(tmp)/'clip')], check=True)
                clips[exe.name].append(features(load(Path(tmp)/'clip.wav')))
    audit(load(args.reference), clips, args.out)
