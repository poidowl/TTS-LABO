"""FS01 reference codec. Each row carries ten independent tones and twelve residual levels."""
import argparse
import struct
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read, write

S = 48000
H = 480
K = 10
N = 2048
ROW = 52
HEADER = struct.Struct("<4sIII")
ATOM = struct.Struct("<HBB")
T = np.arange(-H, H) / S
W = np.hanning(2 * H + 1)[:-1]
edges = np.geomspace(400, 12200, 13) - 200
bins = np.fft.rfftfreq(2 * H, 1 / S)
groups = [(bins >= lo) & (bins < hi) for lo, hi in zip(edges, edges[1:])]


def pack(a):
    return int(np.clip(np.rint(40 * np.log10(max(1e-8, a)) + 210), 0, 255))


def level(q):
    return 10 ** ((q - 210) / 40) if q else 0.


def tone(freq, mag, phase):
    return level(mag) * np.cos(2 * np.pi * (freq * .25 * T + phase / 256))


def encode(x):
    x = np.asarray(x, dtype=float)
    if x.ndim != 1 or not x.size or not np.isfinite(x).all():
        raise ValueError("Expected finite nonempty mono samples")
    n = (len(x) + H - 1) // H
    buf = bytearray(HEADER.pack(b"FS01", S, len(x), n))
    # Centre each 20 ms window at the middle of its 10 ms row.
    pad = np.pad(x, (H // 2, H * 2))
    for i in range(n):
        z = pad[i * H:i * H + 2 * H].copy()
        for _ in range(K):
            m = abs(np.fft.rfft(z * W, N))
            k = 3 + m[3:400].argmax()
            a, b, c = np.log(m[k - 1:k + 2] + 1e-15)
            u = np.clip((a - c) / (2 * (a - 2*b + c) + 1e-20), -.5, .5)
            freq = round(4 * (k + u) * S / N)
            ph = 2 * (z * W) @ np.exp(-2j * np.pi * freq * .25 * T) / H
            args = (0, 0, 0)
            if abs(ph) > 6e-6:
                args = (freq, pack(abs(ph)), round(np.angle(ph) * 128 / np.pi) % 256)
            buf.extend(ATOM.pack(*args))
            # Subtract exactly what the receiver will synthesize.
            z -= tone(*args)
        power = abs(np.fft.rfft(z * W)) ** 2 * 2 / (len(W) * (W @ W))
        buf.extend(pack(np.sqrt(power[g].sum())) for g in groups)
    return bytes(buf)


def decode(buf):
    if len(buf) < HEADER.size:
        raise ValueError("Truncated FS01 header")
    magic, s, length, n = HEADER.unpack_from(buf)
    if magic != b"FS01" or s != S or not length or n != (length + H - 1) // H:
        raise ValueError("Invalid FS01 header")
    if len(buf) != HEADER.size + n * ROW:
        raise ValueError("Invalid FS01 payload size")
    y = np.zeros(n * H + H)
    norm = y.copy()
    rng = np.random.default_rng(108)
    for i in range(n):
        off = HEADER.size + ROW * i
        v = sum(tone(*ATOM.unpack_from(buf, off + ATOM.size*k)) for k in range(K))
        spec = np.zeros(len(bins), complex)
        for g, q in zip(groups, buf[off + 40:off + ROW]):
            phase = np.exp(2j * np.pi * rng.random(g.sum()))
            spec[g] = level(q) * len(W) / np.sqrt(2 * g.sum()) * phase
        idx = slice(i * H, i * H + 2 * H)
        y[idx] += v * W + np.fft.irfft(spec) * np.sqrt(W)
        norm[idx] += W
    return (y / np.maximum(norm, .5))[H // 2:H // 2 + length]


def load(path):
    s, x = read(path)
    if s != S or x.ndim != 1 or (x.dtype != np.int16 and x.dtype.kind != "f"):
        raise ValueError("Use 48 kHz mono PCM16 or float WAV")
    return x.astype(float) / (32768 if x.dtype == np.int16 else 1)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["encode", "decode"])
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    if args.source.resolve() == args.destination.resolve():
        parser.error("Choose a different output path")
    if args.mode == "encode":
        args.destination.write_bytes(encode(load(args.source)))
    else:
        y = decode(args.source.read_bytes())
        write(args.destination, S, (y / max(np.max(abs(y)) / .9, 1) * 32767).round().astype("int16"))
