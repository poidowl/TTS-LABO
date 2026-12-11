"""Astra renderer for KOE1 v1 and experimental KEXP."""

import struct
from pathlib import Path

import numpy as np
from scipy.io.wavfile import write
from scipy.ndimage import gaussian_filter1d


def erb(f):
    return 21.4 * np.log10(1 + 0.00437 * np.maximum(f, 1))


def decode(path, smooth_air=False, *, magnitude_only=False):
    data = Path(path).read_bytes()
    ceilings = None
    if data[:4] == b"E24A":
        from edge24 import separate, limit_air
        data, ceilings = separate(data)
    harmonics = None
    if data[:4] == b"H24A":
        from harmonic import unpack
        data, harmonics, offsets = unpack(data)
    elif magnitude_only:
        raise ValueError("magnitude_only requires H24A")
    if data[:4] == b"K22A":
        from air22 import expand
        data = expand(data)
    if len(data) < 16:
        raise ValueError("Truncated header")
    magic, version, sr, n, h = struct.unpack_from("<4sHIIH", data)
    if magic == b"KOE1" and version == 1:
        bands, floor = 12, -95
    elif magic == b"KEXP":
        bands, floor = version // 256, -(version % 256)
    else:
        raise ValueError("Unsupported format")
    if (
        bands not in (12, 22, 24, 36)
        or floor not in (-95, -115)
        or sr != 24000
        or h != 240
        or not 0 < n <= sr * 300
        or len(data) != 16 + (40 + bands) * ((n + h - 1) // h)
    ):
        raise ValueError("Invalid header or frame count")
    m = np.frombuffer(data, np.uint8, offset=16).reshape(-1, 40 + bands).astype(float)
    pitch = (m[:, 0] + 256 * m[:, 1]) / 32
    if np.any((pitch > 0) & ((pitch < 50) | (pitch > 1200))):
        raise ValueError("pitch out of range")
    env = m[:, 4:32] * 0.5 - 95
    residual = (m[:, 32:40] / 128 - 1) * np.pi
    grid = np.linspace(erb(70), erb(10800), 28)
    N = 512
    freq = np.fft.rfftfreq(N, 1 / sr)
    # Cepstral spectral factorization, H1-H8 carry extra glottal timing.
    logmag = (
        np.array([np.interp(erb(freq), grid, row) for row in env]) * np.log(10) / 20
    )
    cep = np.fft.irfft(logmag, axis=1)
    cep[:, 1 : N // 2] *= 2
    cep[:, N // 2 + 1 :] = 0
    phase = np.fft.rfft(cep, axis=1).imag
    y = np.zeros(len(m) * h)
    rng = np.random.default_rng(144)
    borders = np.flatnonzero(np.diff(np.r_[False, pitch > 0, False].astype(int)))
    for a, b in borders.reshape(-1, 2):
        # One shared cycle clock for an entire voiced run, no frame resets.
        fs = pitch[a:b]
        u = np.arange((b - a) * h) / h + 0.5 / h - 0.5
        ix = np.arange(b - a)
        theta = np.cumsum(np.exp(np.interp(u, ix, np.log(fs)))) * (2 * np.pi / sr)
        tone = np.zeros_like(theta)
        for k in range(1, min(120, int(10900 / min(fs))) + 1):
            fk = k * fs
            direct = harmonics is not None and k <= 24
            if direct:
                amp = harmonics[a:b, k - 1]
            else:
                amp = np.array([np.interp(e, grid, r) for e, r in zip(erb(fk), env[a:b])])
            amp = 10 ** (amp / 20) * np.clip((11000 - fk) / 600, 0, 1)
            if direct and not magnitude_only:
                phi = np.unwrap(offsets[a:b, k - 1])
            else:
                phi = np.array([np.interp(f, freq, r) for f, r in zip(fk, phase[a:b])])
                phi += residual[a:b, k - 1] if k <= 8 else -np.pi / 2
                phi = gaussian_filter1d(
                    np.unwrap(phi), 0.45 if k <= 5 else 1.05, mode="nearest"
                )
            tone += np.interp(u, ix, amp) * np.cos(k * theta + np.interp(u, ix, phi))
        cycle = theta / (2 * np.pi)
        knots = np.arange(int(cycle[-1]) + 2)
        mod = np.interp(cycle, knots, rng.uniform(-1, 1, len(knots)))
        fade = (
            np.sin(
                np.pi / 2 * np.clip(np.minimum(u + 0.5, len(fs) - 0.5 - u) / 0.65, 0, 1)
            )
            ** 2
        )
        y[a * h : b * h] = (
            fade * tone * (1 + 0.20 * mod * np.interp(u, ix, m[a:b, 3] / 255))
        )
    # v1 stores mean power per 512-point bin. Power-complementary overlap.
    air = np.zeros(len(y) + h)
    t = (np.arange(2 * h) + 0.5) / h - 1
    win = np.cos(np.pi * t / 2)
    ag = np.linspace(erb(70), erb(11000), bands)
    if smooth_air:
        if magic != b"KOE1":
            raise ValueError("smooth_air is v1 only")
        # Reduce bin-to-bin noise variance and slow down only weak turbulent gestures.
        db = m[:, 40:] * 0.5 - 95
        s = gaussian_filter1d(db, 1.15, axis=0, mode="nearest")
        slow = np.clip((-db.max(axis=1) - 48) / 24, 0, 1)
        slow *= np.clip(1 - np.max(abs(s - db), axis=1) / 20, 0, 1)
        db = db + (s - db) * slow[:, None]
        for i, row in enumerate(m):
            # Log-frequency and log-amplitude interpolation. No new recorded data.
            density = np.maximum(
                0, 10 ** (np.interp(erb(freq), ag, db[i]) / 10) - 10 ** (-9.5)
            )
            z = rng.normal(size=len(freq)) + 1j * rng.normal(size=len(freq))
            z *= N / np.sqrt(2) * np.sqrt(density) / np.maximum(abs(z), 1e-12)
            z[0] = z[-1] = 0
            noise = np.fft.irfft(z)[: 2 * h]
            gain = np.sqrt(
                1 + np.tanh(-4 * t) * (2 * row[2] / 255 - 1) * (0.85 - 0.63 * slow[i])
            )
            air[i * h : i * h + 2 * h] += win * noise * gain
    else:
        for i, row in enumerate(m):
            power = np.maximum(
                0, 10 ** ((row[40:] * 0.5 + floor) / 10) - 10 ** (floor / 10)
            )
            density = np.interp(erb(freq), ag, power)
            z = rng.normal(size=len(freq)) + 1j * rng.normal(size=len(freq))
            z *= N * 0.5 * np.sqrt(density)
            z[0] = z[-1] = 0
            noise = np.fft.irfft(z)[: 2 * h]
            gain = np.sqrt(1 + np.tanh(-4 * t) * (2 * row[2] / 255 - 1) * 0.85)
            air[i * h : i * h + 2 * h] += win * noise * gain
    noise = air[h // 2 : h // 2 + n]
    if ceilings is not None:
        noise = limit_air(noise, ceilings)
    y = y[:n] + noise
    y *= min(1, 0.97 / max(1e-8, abs(y).max()))
    return sr, np.rint(y * 32767).astype("<i2")


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("source")
    parser.add_argument("wav")
    parser.add_argument("--smooth-air", action="store_true")
    opts = parser.parse_args()
    write(opts.wav, *decode(opts.source, opts.smooth_air))
