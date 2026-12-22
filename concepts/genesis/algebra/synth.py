"""Compile a shared plan to Genesis FS01/132 and AKINA NEON/DM02."""

import json
import struct

import numpy as np
from algebra import AP, AP_INDEX, BODY, DM_KEYS, ENV, LEVEL, REAL_HZ
from io_local import bridge

BANDS = 400 * 30 ** (np.arange(37) / 36) - 200
H = np.arange(1, 25)
EDGES = np.searchsorted(np.arange(481) * 50, BANDS)
BIN = np.arange(481) * 50.0
F0_BOUNDS = (215.0, 420.0)


def level(y):
    return np.clip(np.rint(210 + 40 * np.log10(np.maximum(y, 1.0e-12))), 0, 255).astype("u1")


def akina(lanes):
    """Write existing ROW instructions. Mark every range or voicing decision."""
    audit = dict(clamped=[], quiet=[], unvoiced=[])
    rows = []
    low = [260, 950, 2500, 0, 0, 0]
    high = [1050, 3100, 3800, 1, 1, 1]
    for i, (x, f, rest) in enumerate(
        zip(lanes["rows"], lanes["pitch"], lanes["rest"], strict=True)
    ):
        if rest or x[LEVEL] <= -83.5:
            if not rest:
                audit["quiet"].append(i)
            rows.append(dict(f0=0.0, driveDb=-96.0))
            continue
        voiced = x[AP][0] < 0.5
        body = np.clip(x[BODY], low, high)
        db = float(np.clip(x[LEVEL], -83.0, -20.0))
        hz = float(np.clip(f, *F0_BOUNDS)) if voiced else 0.0
        if not voiced:
            audit["unvoiced"].append(i)
        if (voiced and f != hz) or db != x[LEVEL] or np.any(body != x[BODY]):
            audit["clamped"].append(dict(i=i, hz=hz, db=db, body=body.tolist()))
        rows.append(dict(zip(DM_KEYS, body.tolist(), strict=True), f0=hz, driveDb=db))
    text = bridge("write", json.dumps(rows, allow_nan=False)).decode()
    return text, audit


def phase_response(log_db):
    """Phase of a minimum-phase filter with the supplied power response.
    A modelling choice, never the input signal's sample phases.
    """
    c = np.fft.irfft(log_db * np.log(10) / 20, axis=1)
    half = c.shape[1] // 2
    c[:, 1:half] *= 2
    c[:, half + 1 :] = 0
    return np.fft.rfft(c, axis=1).imag


def fs01(lanes):
    """No octave fold or pitch tracker. Integrate the score clock once.
    Partition each target density into sine and noise powers *before*
    packing, with a single common RMS budget per hop.
    """
    control, hz, rest = lanes["rows"], lanes["pitch"], lanes["rest"]
    n = len(control)
    if n == 0 or n > 60000 or len(hz) != n or len(rest) != n or not np.isfinite(control).all():
        raise ValueError("Invalid plan")
    if not np.isfinite(hz).all() or np.any((~rest) & ((hz < 70) | (hz > 850))):
        raise ValueError("Out-of-range score, refusing octave folding")
    raw = np.zeros((n, 132), "u1")
    ph = phase_response(control[:, ENV])
    # FS01 places each sinusoid's phase at the centre of its hop.
    phase = 0.0
    for i, x in enumerate(control):
        if rest[i]:
            phase = 0.0
            continue
        f = hz[i]
        if i and not rest[i - 1]:
            phase = (phase + 0.005 * (f + hz[i - 1])) % 1
        freq = H * f
        use = freq < min(12000, 65535 * 0.25)
        envelope = x[ENV]
        aper = np.clip(x[AP], 0, 1)
        tonal = 10 ** (0.1 * np.interp(freq, REAL_HZ, envelope))
        share = np.interp(freq, REAL_HZ[AP_INDEX], aper) ** 2
        power = np.where(use, tonal * f * (1.0 - share), 0.0)
        # The residual includes bands above the last harmonic representable
        # by this row. It is stochastic and retains no source waveform.
        noise = 10 ** (0.1 * np.interp(BIN, REAL_HZ, envelope))
        noise *= np.where(BIN <= 24.5 * f, np.interp(BIN, REAL_HZ[AP_INDEX], aper) ** 2, 1.0)
        cdf = np.r_[0.0, np.cumsum(noise * 50.0)]
        res = np.diff(cdf[EDGES])
        budget = 10 ** (0.1 * x[LEVEL]) / max(1.0e-16, power.sum() + res.sum())
        m = level(np.sqrt(2.0 * power * budget))
        q = np.where(m > 0, np.rint(freq * 4), 0).astype(int)
        angles = phase * H + np.interp(freq, REAL_HZ, ph[i]) / (2 * np.pi)
        atoms = raw[i, :96].reshape(24, 4)
        atoms[:, 0] = q % 256
        atoms[:, 1] = q // 256
        atoms[:, 2] = m
        atoms[:, 3] = np.where(m > 0, np.rint(256 * angles).astype(int) % 256, 0)
        raw[i, 96:] = level(np.sqrt(res * budget))
    return struct.pack("<4sIII", b"FS01", 48000, n * 480, n) + raw.tobytes()


def play(data, op="play", seed=108):
    out = np.frombuffer(bridge(op, data, seed), dtype="<f4").astype("d")
    if not out.size or not np.isfinite(out).all():
        raise ValueError("Invalid audio")
    return out
