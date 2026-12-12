"""Astra encoder for KOE1 v1 and experimental KEXP."""

import struct
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read

from astra import erb

sr = 24000
H = 240
N = 512


def track(x, centers):
    # Normalized correlation between symmetric sample pairs, shortest credible period.
    lags = np.arange(36, 291)
    pad = np.pad(x, 600)
    out = []
    for c in centers:
        z = pad[c + 600 - 420 : c + 600 + 420]
        z = z - z.mean()
        if np.mean(z * z) < 1e-9:
            out.append(0)
            continue
        ac = np.fft.irfft(abs(np.fft.rfft(z, 2048)) ** 2)
        energy = np.r_[0, np.cumsum(z * z)]
        score = 2 * ac[lags] / (energy[840 - lags] + energy[-1] - energy[lags] + 1e-12)
        peaks = np.where((score[1:-1] > score[:-2]) & (score[1:-1] >= score[2:]))[0] + 1
        if not len(peaks):
            out.append(0)
            continue
        j = peaks[np.argmax(score[peaks] - 0.00062 * lags[peaks])]
        if score[j] < 0.57:
            out.append(0)
            continue
        a, b, d = score[j - 1 : j + 2]
        out.append(sr / (lags[j] + 0.5 * (a - d) / (a - 2 * b + d)))
    f = np.array(out)
    for i in range(1, len(f) - 1):
        if f[i - 1] * f[i + 1] and abs(np.log(f[i - 1] / f[i + 1])) < 0.11:
            mid = np.sqrt(f[i - 1] * f[i + 1])
            if abs(f[i] / mid - 1) > 0.26:
                f[i] = mid
        elif not f[i - 1] and not f[i + 1]:
            f[i] = 0
    return f


def q(db):
    return np.clip(np.rint((db + 95) * 2), 0, 255).astype("u1")


def encode(path, bands=None, floor=-95, *, carry=False, wind_guard=False):
    standard = bands is None
    if wind_guard and (not standard or floor != -95):
        raise ValueError("wind_guard requires standard KOE1")
    if standard:
        bands = 12
    if (
        bands not in (12, 22, 24, 36)
        or floor not in (-95, -115)
        or (standard and floor != -95)
    ):
        raise ValueError("Invalid air parameters")
    rate, pcm = read(path)
    if (
        rate != sr
        or pcm.ndim != 1
        or pcm.dtype != np.int16
        or not 0 < len(pcm) <= sr * 300
    ):
        raise ValueError("24 kHz mono PCM16, 0–300s")
    n = len(pcm)
    x = np.pad(pcm / 32768.0, (0, (-n) % H))
    centers = np.arange(H // 2, len(x), H)
    F = np.round(track(x, centers) * 32) / 32
    if carry:
        from carry import extend
        F = np.round(extend(x, F) * 32) / 32
    m = np.zeros((len(F), 40 + bands), "u1")
    m[:, :2] = np.rint(F * 32).astype("<u2").view("u1").reshape(-1, 2)
    power = np.mean(x.reshape(-1, 2, H // 2) ** 2, axis=2) + 1e-12
    m[:, 2] = np.rint(255 * power[:, 0] / power.sum(1))
    vg = np.linspace(erb(70), erb(10800), 28)
    ag = np.linspace(erb(70), erb(11000), bands)
    bins = np.fft.rfftfreq(N, 1 / sr)
    W = np.maximum(0, 1 - abs(erb(bins)[None, :] - ag[:, None]) / (ag[1] - ag[0]))
    W[:, (bins < 55) | (bins > 11500)] = 0
    W /= W.sum(1, keepdims=True)
    win = np.hanning(2 * H)
    padded = np.pad(x, H)
    # Map samples into continuous cycle coordinates. Voiced and noisy components
    # separate by agreement across neighboring cycles, even during glides.
    if np.any(F):
        hz = np.interp(np.arange(len(x)), centers[F > 0], F[F > 0])
        cycles = np.cumsum(hz / sr)
    for i, (c, f) in enumerate(zip(centers, F)):
        buf = padded[c : c + 2 * H].copy()
        if f:
            pos = cycles[c] + np.arange(-2 * 256, 2 * 256) / 256
            blocks = np.interp(pos, cycles, x, left=0, right=0).reshape(4, 256)
            level = np.sqrt(np.mean(blocks**2, axis=1) + 1e-12)
            m[i, 3] = round(255 * min(1, abs(level[1] - level[2]) / level[1:3].mean()))
            # Weighted complex harmonic measurements in glottal time.
            frame = blocks.ravel()
            w = np.hanning(len(frame))
            K = min(120, int(10900 / f))
            harmonics = np.fft.rfft(frame * w)[4 : 4 * K + 1 : 4] * 2 / w.sum()
            freq = f * np.arange(1, K + 1)
            amp = 20 * np.log10(np.maximum(abs(harmonics), 1e-7))
            m[i, 4:32] = q(np.interp(vg, erb(freq), amp))
            logmag = (
                np.interp(erb(bins), vg, m[i, 4:32].astype(float) / 2 - 95)
                * np.log(10)
                / 20
            )
            cep = np.fft.irfft(logmag)
            cep[1:256] *= 2
            cep[257:] = 0
            minimum = np.interp(freq[:8], bins, np.fft.rfft(cep).imag)
            delta = np.angle(harmonics[:8]) - minimum
            delta -= np.arange(1, len(delta) + 1) * delta[0]
            m[i, 32:40] = np.rint(128 + delta * 128 / np.pi) % 256
            # Difference from both adjacent pitch cycles, normalized for noise power.
            cp = cycles[np.clip(np.arange(c - H, c + H), 0, len(x) - 1)]
            neighbors = 0.5 * (
                np.interp(cp - 1, cycles, x) + np.interp(cp + 1, cycles, x)
            )
            buf = (buf - neighbors) / np.sqrt(1.5)
        P = abs(np.fft.rfft(buf * win, N)) ** 2 * 2 / (N * np.sum(win**2))
        m[i, 40:] = np.clip(np.rint((10 * np.log10(W @ P + 1e-12) - floor) * 2), 0, 255)
        if wind_guard and not f and m[i, 41] > 0:
            # The 187 Hz air channel also pools bins at 234–328 Hz.
            # Bound it by the 141/187 Hz pair with 3 dB headroom. Keep a
            # nonzero code so the decoder consumes the same random draws.
            limit = round((10 * np.log10(P[3:5].mean() + 1e-12) + 3 - floor) * 2)
            m[i, 41] = max(1, min(int(m[i, 41]), limit))
    if standard:
        return struct.pack("<4sHIIH", b"KOE1", 1, sr, n, H) + m.tobytes()
    return struct.pack("<4sHIIH", b"KEXP", bands * 256 - floor, sr, n, H) + m.tobytes()


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("wav")
    parser.add_argument("output", type=Path)
    parser.add_argument("--bands", type=int, choices=(12, 22, 24, 36))
    parser.add_argument("--floor", type=int, default=-95, choices=(-95, -115))
    parser.add_argument("--carry", action="store_true", help="experimental low-band voicing extension")
    parser.add_argument("--wind-guard", action="store_true",
                        help="limit low air spill on unvoiced KOE1 hops")
    opts = parser.parse_args()
    if opts.output.suffix != (".kexp" if opts.bands else ".koe"):
        parser.error("Use .kexp with --bands, otherwise .koe")
    opts.output.write_bytes(encode(opts.wav, opts.bands, opts.floor, carry=opts.carry,
                                       wind_guard=opts.wind_guard))
