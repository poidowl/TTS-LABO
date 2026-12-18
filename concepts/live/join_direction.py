"""Offline splice controls inspired by Neon DM01 (7e41144).

Pass independent PCM16 mono WAV files of equal sample rate. Fit PCA on
natural 10 ms envelope increments from all other files. For each real step
find a distant frame in the same recording giving almost the same step length.
Only the destination changes. A win means the artificial jump scores higher.
No labels of audibility, no production threshold, no stored voice parameters.
"""
import sys
import wave
import numpy as np


def envelope(path):
    with wave.open(path, 'rb') as w:
        rate = w.getframerate()
        if (w.getnchannels(), w.getsampwidth()) != (1, 2) or rate % 100 or rate < 24000:
            raise ValueError('expected mono PCM16, rate >= 24 kHz divisible by 100')
        x = np.frombuffer(w.readframes(w.getnframes()), '<i2').astype(float)
    hop = rate // 100
    frames = x[:len(x)//hop*hop].reshape(-1, hop)
    power = abs(np.fft.rfft(frames*np.hanning(hop)))[:, 1:97]**2
    bands = np.sqrt(power.reshape(len(x)//hop, 48, 2).sum(2))
    norm = np.linalg.norm(bands, axis=1)
    active = norm > norm.max(initial=0)*.03
    return rate, bands / np.maximum(norm[:, None], 1e-12), active


def score(history, step, axes):
    # Fraction outside the learned subspace, local participation ratio,
    # and change in direction relative to the last step.
    motion = np.vstack((history, step))
    gram = motion @ motion.T
    dim = np.trace(gram)**2 / np.sum(gram**2)
    unit = step / np.linalg.norm(step)
    return np.array([1-np.sum((axes @ unit)**2), dim,
                     1-history[-1] @ unit/np.linalg.norm(history[-1])])


def trial(x, active, axes):
    for i in range(5, len(x)-1):
        if not active[i-5:i+2].all():
            continue
        h = np.diff(x[i-5:i+1], axis=0)
        d = np.linalg.norm(x-x[i], axis=1)
        size = d[i+1]
        if min(size, np.linalg.norm(h[-1])) < 1e-8:
            continue
        eligible = np.flatnonzero(active & (abs(np.arange(len(x))-i) >= 15)
                                  & (abs(d-size) <= .03*size))
        if not len(eligible):
            continue
        j = eligible[np.argmin(abs(d[eligible]-size))]
        yield score(h, x[j]-x[i], axes) - score(h, x[i+1]-x[i], axes)


def main(paths):
    data = [envelope(p) for p in paths]
    if len(data) < 2 or len({r for r, _, _ in data}) != 1:
        raise ValueError('need at least two files at one rate')
    steps = [np.diff(x, axis=0)[a[1:] & a[:-1]] for _, x, a in data]
    print('pairs,off_axis,dimension,turn (wins with half credit for ties)')
    for k, (_, x, active) in enumerate(data):
        train = np.vstack(steps[:k]+steps[k+1:])
        if np.linalg.matrix_rank(train) < 10:
            raise ValueError('insufficient active training data')
        # Symmetric +/- steps have zero mean. Never center test steps on test data.
        axes = np.linalg.svd(train, full_matrices=False)[2][:10]
        rows = np.asarray(list(trial(x, active, axes)))
        print(len(rows), *((np.sign(rows).mean(0)+1)/2 if len(rows) else []), sep=',')


if __name__ == '__main__':
    main(sys.argv[1:])
