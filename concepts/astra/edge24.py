"""Experimental 2.5 ms noise ceilings for H24A, measured on the source."""
import struct
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read
from scipy.signal import firwin

STEP = 60
LOW = firwin(49, 2200, fs=24000)


def split(x):
    low = np.convolve(x, LOW, 'full')[24:24+len(x)]
    return low, x - low


def levels(x):
    blocks = np.pad(x, (0, -len(x) % STEP)).reshape(-1, STEP)
    return 10 * np.log10(np.mean(blocks**2, axis=1) + 1e-12)


def encode_edge(source, h24):
    from harmonic import unpack
    unpack(h24)
    rate, pcm = read(source)
    n = struct.unpack_from('<I', h24, 10)[0]
    if rate != 24000 or pcm.shape != (n,) or pcm.dtype != np.int16:
        raise ValueError("Expected corresponding 24 kHz mono PCM16 source")
    db = np.column_stack([levels(b) for b in split(pcm / 32768.)])
    return b'E24A' + h24[4:] + np.clip(np.rint(db + 120), 0, 120).astype('u1').tobytes()


def separate(data):
    if len(data) < 16 or data[:6] != b'E24A\x01\x00':
        raise ValueError("Invalid E24A")
    n = struct.unpack_from('<I', data, 10)[0]
    size = 2 * ((n + STEP - 1) // STEP)
    if not n or len(data) < size + 16:
        raise ValueError("Invalid E24A size")
    codes = np.frombuffer(data[-size:], 'u1').reshape(-1, 2)
    if codes.max() > 120:
        raise ValueError("Invalid envelope")
    return b'H24A' + data[4:-size], codes.astype(float) - 120


def limit_air(air, db):
    out = np.zeros_like(air)
    for band, ceiling in zip(split(air), db.T):
        # Leave ordinary variations alone. Smooth changes around block edges.
        excess = levels(band) - ceiling
        attenuation = np.minimum(0, 3 - excess) * np.clip((excess - 5) / 5, 0, 1)
        gain = np.repeat(10 ** (attenuation / 20), STEP)[:len(air)]
        gain = np.convolve(np.pad(gain, 6, mode='edge'), np.ones(13)/13, 'valid')
        out += gain * band
    return out


if __name__ == '__main__':
    import sys
    from scipy.io.wavfile import write
    from astra import decode
    src, folder = sys.argv[1:]
    root = Path(folder)
    p = root / 'voice.e24'
    p.write_bytes(encode_edge(src, (root / 'voice.h24').read_bytes()))
    write(root / 'soft.wav', *decode(p))
