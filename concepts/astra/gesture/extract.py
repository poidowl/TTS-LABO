import sys
from pathlib import Path

sys.path.insert(
    0, str(Path(__file__).resolve().parents[3] / "tools" / "voice-metrics-77")
)
import metrics77 as m
import numpy as np
from scipy.signal import resample_poly


def extract(path):
    x, _ = m.load(path)
    n = round(len(x) / 480)
    x16 = resample_poly(x, 1, 3)
    f = np.fft.rfftfreq(2048, 1 / 48000)
    parts = []
    for i in range(0, n, 800):
        center = np.arange(i, min(i + 800, n)) * 480 + 240
        per, ap = m.yin16(x16, center / 3)
        X = m.fr(x, center - 720, 1440)
        P = np.abs(np.fft.rfft(X * np.hanning(1440), 2048)) ** 2
        level = 10 * np.log10(1e-12 + np.mean(X[:, 480:960] ** 2, axis=1))
        bands = [
            80,
            430,
            620,
            870,
            1140,
            1550,
            1950,
            2350,
            2850,
            3400,
            4500,
            6100,
            9400,
        ]
        E = np.array(
            [
                10 * np.log10(1e-10 + P[:, (f >= a) & (f < b)].sum(1))
                for a, b in zip(bands, bands[1:])
            ]
        ).T
        parts.append(np.c_[level, 48000 / per, ap, E])
    return np.vstack(parts)


if __name__ == "__main__":
    np.save(sys.argv[2], extract(sys.argv[1]))
