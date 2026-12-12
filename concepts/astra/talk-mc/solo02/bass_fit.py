"""One offline KOE1 correction after a trial render. See BASS_FIT.md."""
import argparse
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read
from scipy.signal import butter, sosfiltfilt

from balance_probe import data, pitch, cuts
from low_probe import db


def band(y, limits=(70, 240)):
    return sosfiltfilt(butter(5, limits, fs=24000, btype='bandpass', output='sos'), y)


def levels(x):
    return db(np.mean(np.pad(x, (0, -len(x) % 240)).reshape(-1, 240)**2, 1))


def fit(m, original, replay):
    # Limit boosts and spare air near a low coded fundamental.
    f = pitch(m)
    mask = ((f == 0) | (f > 300)) & (levels(original) > -70)
    gain = np.clip(levels(band(original)) - levels(band(replay)), -12, 6)
    out = m.copy()
    delta = np.rint(2*gain)  # KOE1 uses half-dB steps.
    for j in (40, 41):
        use = mask & (m[:, j] > 0)
        out[use, j] = np.clip(m[use, j]+delta[use], 1, 255)
    return out


def audit(signals, starts):
    starts = starts[(starts+9)*240 <= signals.shape[1]]
    if not len(starts):
        raise ValueError('no eligible boundaries')
    print('windows', len(starts), 'rows: before / after')
    for limits in [(70, 240), (250, 600), (3500, 8000)]:
        b = band(signals, limits)
        p = b[:, starts[:, None]*240+np.arange(2160)]**2
        windows = np.maximum(-95., db(p.reshape(3, len(starts), 9, 240).mean(-1)))
        err = np.abs(windows[1:]-windows[0]).mean(-1)
        if limits == (70, 240):
            energy = p.sum(-1)
            centre = (p @ np.arange(2160))/24/np.maximum(energy, 1e-20)
            sums = np.pad(p.cumsum(2), ((0, 0), (0, 0), (1, 0)))
            peak = (sums[:, :, 240:]-sums[:, :, :-240]).argmax(2)/24+5
            stats = np.stack([db(energy/2160), centre, peak], axis=2)
            errors = abs(stats[1:]-stats[0])
            print('median abs error: dB, centre ms, peak ms', np.median(errors, 1).round(2))
        print(limits, 'mean absolute hop error dB', err.mean(1).round(3),
              'improved', (err[1]<err[0]-1e-6).sum(), 'worse', (err[1]>err[0]+1e-6).sum())


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('wav')
    p.add_argument('koe', type=Path)
    p.add_argument('replay', type=Path)
    p.add_argument('output', type=Path)
    p.add_argument('--audit', nargs=2, type=Path, metavar=('BASE_KOE', 'FITTED_F32'))
    args = p.parse_args()
    sr, pcm = read(args.wav)
    if sr != 24000 or pcm.ndim != 1 or pcm.dtype != np.int16 or len(pcm) < 240:
        p.error('expected mono 24 kHz PCM16 speech')
    original = pcm/32768.
    def load(path):
        y = np.fromfile(path, '<f4').astype(float)
        if y.shape != pcm.shape or not np.isfinite(y).all():
            p.error('invalid replay')
        return y
    replay = load(args.replay)
    buf = args.koe.read_bytes()
    if int.from_bytes(buf[10:14], 'little') != len(pcm):
        p.error('KOE duration mismatch')
    result = buf[:16]+fit(data(args.koe), original, replay).tobytes()
    if args.audit:
        base, trial = args.audit
        if args.output.read_bytes() != result or base.read_bytes()[:16] != buf[:16]:
            p.error('unexpected KOE input')
        audit(np.stack([original, replay, load(trial)]), cuts(data(base)))
    else:
        with args.output.open('xb') as file:
            file.write(result)
