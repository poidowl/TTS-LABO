"""Test what a cycle-level byte captures on deterministic signals.

Only the two middle cycles enter the encoder's byte. The four-cycle
contrast is a diagnostic. It does not change the format or any renderer.
"""
from pathlib import Path
import sys
import tempfile

import numpy as np
from scipy.io import wavfile


def contrasts(level):
    """Return two *signed* byte-scale contrasts from four RMS values.

    The first magnitude, rounded and saturated, is the current byte.
    The second annihilates constant, linear and quadratic log-level trends.
    It gives the same contrast as the first for exact alternating levels.
    """
    x = np.asarray(level, dtype=float)
    if x.ndim == 0 or x.shape[-1] != 4 or not np.isfinite(x).all() or (x <= 0).any():
        raise ValueError("expected four finite, positive RMS values")
    a, b, c, d = np.moveaxis(np.log(x), -1, 0)
    mid = c - b
    detail = (a - 3 * b + 3 * c - d) / 4
    return 510 * np.tanh(mid / 2), 510 * np.tanh(detail / 2)


def byte(values):
    return np.rint(np.minimum(255., np.abs(values))).astype("u1")


def cycles(x, f0):
    """Four 256-sample periods at each voiced row centre, like analysis.py.

    Use on complete, zero-padded rows at 24 kHz. The caller must exclude
    boundaries and silence when interpreting the contrast.
    """
    x, f0 = np.asarray(x, float), np.asarray(f0, float)
    if x.ndim != 1 or not x.size or f0.ndim != 1 or len(x) != len(f0) * 240:
        raise ValueError("expected 240 samples per pitch value")
    if not np.isfinite(x).all() or not np.isfinite(f0).all() or (f0 < 0).any():
        raise ValueError("expected finite audio and nonnegative pitch")
    active = f0 > 0
    if not np.any(active):
        return np.empty((0, 4))
    centres = np.arange(120, len(x), 240)[active]
    phase = np.cumsum(np.interp(np.arange(len(x)), centres, f0[active]) / 24000)
    # Bound the temporary array for longer inputs.
    out = np.empty((len(centres), 4))
    for start in range(0, len(centres), 256):
        group = centres[start:start+256]
        pos = phase[group, None] + np.arange(-512, 512) / 256
        y = np.interp(pos, phase, x, left=0, right=0).reshape(-1, 4, 256)
        out[start:start+len(group)] = np.sqrt((y*y).mean(axis=2) + 1e-12)
    return out


def tone(kind, code=18):
    """200 Hz, 36 rows. A cycle lasts exactly 120 samples."""
    if not isinstance(code, int) or not 0 <= code <= 28:
        raise ValueError("expected an integer test code in [0,28]")
    t = np.arange(36 * 240) / 120.
    delta = code / 510.
    slope = np.log1p(delta) - np.log1p(-delta)
    shape = np.clip(t - 36, -16, 16)
    if kind == "flat":
        amp = np.ones_like(t)
    elif kind in ("rise", "fall"):
        amp = np.exp(slope * shape * (1 if kind == "rise" else -1))
    elif kind == "alternate":
        amp = 1 + delta * np.where(np.floor(t).astype(int) % 2 == 0, 1, -1)
    else:
        raise ValueError("unknown control")
    phase = t * 2 * np.pi
    pcm = .090 * amp * (np.sin(phase) + .29*np.sin(2*phase) + .14*np.sin(3*phase))
    if np.max(abs(pcm)) >= 1:
        raise ValueError("control would clip")
    return np.rint(pcm * 32767).astype("<i2")


def check(encode):
    """Run the actual encoder, then recompute the byte on its own clock."""
    out = {}
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "control.wav"
        for kind in ("flat", "rise", "fall", "alternate"):
            pcm = tone(kind)
            wavfile.write(path, 24000, pcm)
            packed = encode(path)
            if packed[:4] != b"KOE1":
                raise ValueError("expected the standard KOE1 encoder")
            rows = np.frombuffer(packed, "u1", offset=16).reshape(-1, 52)
            f0 = (rows[:, 0].astype(int) + 256 * rows[:, 1].astype(int)) / 32.
            indices = np.flatnonzero(f0)
            plain, detail = contrasts(cycles(pcm/32768., f0))
            if not np.array_equal(byte(plain), rows[indices, 3]):
                raise ValueError("cycle measurement does not match the encoder")
            keep = (indices >= 12) & (indices < 24)
            if keep.sum() != 12:
                raise ValueError("expected all twelve interior rows to be voiced")
            out[kind] = dict(
                f0_range=[float(f0[12:24].min()), float(f0[12:24].max())],
                encoded=rows[12:24, 3].tolist(),
                signed=np.rint(plain[keep]).astype(int).tolist(),
                detail=byte(detail[keep]).tolist(),
            )
    return out



def round_trip(encode, decode):
    """Change only the middle byte-3 values and remeasure the centre.

    Evaluate ten of the twelve interior rows to leave an interpolation
    margin. Reuse the encoded clock for all decodes.
    """
    results = {}
    with tempfile.TemporaryDirectory() as folder:
        source = Path(folder) / "control.wav"
        trial = Path(folder) / "trial.koe"
        for kind in ("flat", "rise", "fall", "alternate"):
            pcm = tone(kind)
            wavfile.write(source, 24000, pcm)
            packed = encode(source)
            rows = np.frombuffer(packed, "u1", offset=16).reshape(-1, 52)
            f0 = (rows[:, 0].astype(int) + 256 * rows[:, 1].astype(int)) / 32.
            voiced = np.flatnonzero(f0)
            inner = (voiced >= 12) & (voiced < 24)
            centre = (voiced >= 13) & (voiced < 23)
            if inner.sum() != 12 or centre.sum() != 10:
                raise ValueError("expected twelve voiced control rows")
            _, detail = contrasts(cycles(pcm/32768., f0))
            original = rows[12:24, 3]
            def measure(x):
                trend, rapid = contrasts(cycles(x/32768., f0))
                return dict(
                    mean_signed=float(trend[centre].mean()),
                    mean_detail=float(abs(rapid[centre]).mean()),
                    error=float(abs(rapid[centre] - detail[centre]).mean()),
                )
            control = {"input": measure(pcm)}
            for label, q in (("original", original), ("zero", 0),
                             ("detail", byte(detail[inner]))):
                new = rows.copy()
                new[12:24, 3] = q
                trial.write_bytes(packed[:16] + new.tobytes())
                rate, out = decode(trial)
                if rate != 24000 or out.shape != pcm.shape:
                    raise ValueError("unexpected decoder output")
                control[label] = measure(out)
            results[kind] = control
    return results


if __name__ == "__main__":
    import json
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    try:
        from analysis import encode
        from astra import decode
    finally:
        sys.path.pop(0)
    print(json.dumps({"encoder": check(encode), "reader": round_trip(encode, decode)}, indent=2))
