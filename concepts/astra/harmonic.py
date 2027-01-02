"""H24 experiment: optional harmonic magnitudes and phase relative to the renderer clock."""
import struct

import numpy as np
from scipy.io.wavfile import read

from air22 import expand
from analysis import H, sr, q


def encode_h24(source, compact):
    expand(compact)
    rate, pcm = read(source)
    n = struct.unpack_from('<I', compact, 10)[0]
    if rate != sr or pcm.shape != (n,) or pcm.dtype != np.int16:
        raise ValueError("Expected matching 24 kHz mono PCM16")
    rows = np.frombuffer(compact, 'u1', offset=16).reshape(-1, 52)
    pitch = rows[:, :2].copy().view('<u2').ravel() / 32
    if np.any((pitch > 0) & ((pitch < 50) | (pitch > 1200))):
        raise ValueError("Invalid pitch")
    extra = np.zeros((len(rows), 48), 'u1')
    x = np.pad(pcm / 32768., (0, (-n) % H))
    centers = np.arange(H // 2, len(x), H)
    voiced = pitch > 0
    if voiced.any():
        cycles = np.cumsum(np.interp(np.arange(len(x)), centers[voiced], pitch[voiced]) / sr)
        win = np.hanning(1024)
        borders = np.flatnonzero(np.diff(np.r_[False, voiced, False].astype(int)))
        for a, b in borders.reshape(-1, 2):
            u = np.arange((b - a) * H) / H + 0.5 / H - 0.5
            clock = np.cumsum(np.exp(np.interp(u, np.arange(b-a), np.log(pitch[a:b])))) / sr
            for i in range(a, b):
                c = centers[i]
                pos = cycles[c] + np.arange(-512, 512) / 256
                y = np.interp(pos, cycles, x, left=0, right=0)
                z = np.fft.rfft(win * y)[4:97:4] * 2 / win.sum()
                extra[i, :24] = q(20 * np.log10(np.maximum(abs(z), 1e-7)))
                delta = np.angle(z) / (2*np.pi) - clock[c-a*H] * np.arange(1, 25)
                extra[i, 24:] = np.rint(256 * delta) % 256
    return b'H24A' + compact[4:16] + compact[16:] + extra[voiced].tobytes()


def unpack(data):
    if len(data) < 16 or data[:6] != b'H24A\x01\x00':
        raise ValueError("Invalid H24A")
    n = struct.unpack_from('<I', data, 10)[0]
    count = (n + H - 1) // H
    end = 16 + count * 52
    core = b'K22A' + data[4:end]
    expanded = expand(core)
    rows = np.frombuffer(core, 'u1', offset=16).reshape(count, 52)
    voiced = rows[:, :2].any(axis=1)
    if len(data) != end + 48 * voiced.sum():
        raise ValueError("Invalid harmonic payload size")
    extra = np.zeros((count, 48), 'u1')
    extra[voiced] = np.frombuffer(data, 'u1', offset=end).reshape(-1, 48)
    return expanded, extra[:, :24] * 0.5 - 95, extra[:, 24:] * (2*np.pi/256)
