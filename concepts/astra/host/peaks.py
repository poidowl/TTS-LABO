"""Find newly exposed local treble peaks in two time-aligned 24 kHz renders."""
import argparse
import json

import numpy as np
from scipy.io import wavfile


def read(path):
    rate, pcm = wavfile.read(path)
    if rate != 24000 or pcm.ndim != 1 or pcm.dtype != np.int16:
        raise ValueError("expected 24 kHz mono signed 16-bit PCM")
    return pcm.astype(float) / 32768.


def peaks(x):
    """20 ms Hann windows, 5 ms hop. Both flanks are 25 ms from the centre."""
    a = np.asarray(x, float)
    if a.ndim != 1 or not 1680 <= len(a) <= 720000 or not np.isfinite(a).all():
        raise ValueError("expected 70 ms to 30 s of finite mono audio")
    frames = np.lib.stride_tricks.sliding_window_view(a, 480)[::120]
    window = np.hanning(480)
    wave = (frames - frames.mean(axis=1, keepdims=True)) * window
    power = 2 * abs(np.fft.rfft(wave, n=960)) ** 2 / (960 * (window @ window))

    def band(lo, hi):
        return 10 * np.log10(np.maximum(power[:, lo // 25:hi // 25].sum(1), 1e-12))

    ref = np.percentile(band(100, 11000), 90)
    high = band(3500, 8000)
    here = high[5:-5]
    flank = np.maximum(high[:-10], high[10:])
    keep = ((here >= high[4:-6]) & (here > high[6:-4]) &
            (here > ref - 30) & (here - flank > 12))
    return high, np.flatnonzero(keep) + 5


def compare(x, y):
    if len(x) != len(y):
        raise ValueError("expected two renders on the same clock")
    a, left = peaks(x)
    b, right = peaks(y)

    def missing(indices, others):
        return [i for i in indices if not np.any(np.abs(others - i) <= 2)]

    added = []
    for i in missing(right, left):
        # Distinguish a louder peak from the same level with quieter neighbours.
        previous_peak = a[i-2:i+3].max()
        before = max(a[i-5], a[i+5])
        after = max(b[i-5], b[i+5])
        added.append(dict(ms=int(i * 5 + 10), peak_change_db=float(b[i] - previous_peak),
                          flank_change_db=float(after - before),
                          prominence_db=float(b[i] - after)))
    return dict(before=len(left), after=len(right), added=added,
                missing_ms=[int(i * 5 + 10) for i in missing(left, right)])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('before')
    parser.add_argument('after')
    args = parser.parse_args()
    try:
        print(json.dumps(compare(read(args.before), read(args.after)), indent=2))
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
