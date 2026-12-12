"""Local half-frequency and period-doubling screen, not a pitch classifier."""
import argparse

import numpy as np
from scipy.io.wavfile import read
from scipy.signal import butter, sosfiltfilt


def measure(v):
    a = abs(np.fft.rfft(v*np.hanning(len(v)), 24000))
    peak = 245 + np.argmax(a[245:440])
    lag = round(24000/peak)

    def similarity(k):
        x, y = v[:-k], v[k:]
        return 2*(x@y)/max(x@x+y@y, 1e-20)

    ratio = 20*np.log10(max(a[round(peak/2)], 1e-12)/max(a[peak], 1e-12))
    return peak, ratio, similarity(lag), similarity(2*lag)


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('wav')
    args = p.parse_args()
    sr, x = read(args.wav)
    if sr != 24000 or x.ndim != 1 or x.dtype != np.int16 or len(x) < 1970*240+360:
        p.error('expected sample_all_talk, mono 24 kHz PCM16')
    t = np.arange(720)/sr
    tone = np.sin(2*np.pi*400*t)
    plain = measure(tone)
    doubled = measure(tone+.3*np.sin(2*np.pi*200*t))
    assert plain[1] < -60 and -11 < doubled[1] < -10 and doubled[3] > doubled[2]+.1
    y = sosfiltfilt(butter(4, 1200, fs=sr, output='sos'), x/32768.)
    print('time, peak Hz, half relative dB, similarity at T and 2T')
    for i in range(1961, 1971):
        print(i/100, np.round(measure(y[i*240-360:i*240+360]), 3))
