"""12-byte aperiodic payload for the experimental K22A format."""
import struct

import numpy as np


def pack(data):
    if data[:6] != b'KEXP\x73\x16':
        raise ValueError("Expected 22 bands at -115 dB")
    rows = np.frombuffer(data, 'u1', offset=16).reshape(-1, 62)
    air = rows[:, 40:].astype(int)
    peak = air.max(axis=1, keepdims=True)
    # Half-dB input. Reserve nibble 0 for silence, 15 for peak.
    codes = np.where(air == 0, 0, np.maximum(0, 15 - (peak - air + 4) // 8))
    pairs = codes[:, ::2] * 16 + codes[:, 1::2]
    out = np.column_stack((rows[:, :40], peak, pairs)).astype('u1')
    return b'K22A\x01\x00' + data[6:16] + out.tobytes()


def expand(data):
    if data[:6] != b'K22A\x01\x00' or len(data) < 16:
        raise ValueError("Expected K22A v1")
    sr, n, hop = struct.unpack_from('<IIH', data, 6)
    if (sr, hop) != (24000, 240) or not 0 < n <= sr * 300 or len(data) != 16 + 52 * ((n + 239) // 240):
        raise ValueError("Invalid header or frame count")
    rows = np.frombuffer(data, 'u1', offset=16).reshape(-1, 52)
    pairs = rows[:, 41:].astype(int)
    codes = np.stack((pairs >> 4, pairs & 15), axis=2).reshape(-1, 22)
    air = np.where(codes == 0, 0, np.maximum(0, rows[:, 40:41] - (15 - codes) * 8))
    out = np.column_stack((rows[:, :40], air)).astype('u1')
    return b'KEXP\x73\x16' + data[6:16] + out.tobytes()
