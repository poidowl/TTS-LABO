"""Shift one periodic waveform under a fixed grid. No waveform is saved."""
from pathlib import Path
import sys
import tempfile

import numpy as np
from scipy.io import wavfile

from cycle_probe import byte, contrasts, cycles


def repeating(pitch=300, count=36, code=18):
    """An integer-period test at 200, 300 or 400 Hz. Exactly cyclic."""
    if pitch not in (200, 300, 400) or count < 20 or count % 2:
        raise ValueError("expected an even row count >=20 and pitch 200, 300 or 400")
    if not 0 <= code <= 255:
        raise ValueError("expected byte-scale modulation")
    step = 24000 // pitch
    t = np.arange(2*step)
    phase = 2*np.pi * (t % step) / step
    scale = 1 + code / 510. * np.where(t < step, 1., -1.)
    y = .09 * scale * (np.sin(phase) + .29*np.sin(2*phase) + .14*np.sin(3*phase))
    return np.tile(np.rint(y * 32767).astype("<i2"), count*240 // (2*step))


def across_phases(x, f0):
    """Measure a repeat in corresponding samples before reducing to cycle RMS.

    For eight consecutive cycles, form two nonoverlapping four-cycle contrasts.
    A repeated period-two difference has like sign in both groups. Ordinary
    noise can increase a single contrast without the two agreeing.
    Columns are pooled size, repeated size, cosine agreement, unsigned
    carrier match, and the split projection estimate. The last is a noisy
    ratio that can exceed 1. Use only with adequate size and agreement.
    """
    x, f0 = np.asarray(x, float), np.asarray(f0, float)
    if x.ndim != 1 or f0.ndim != 1 or not len(x) or len(x) != 240 * len(f0):
        raise ValueError("expected 240 samples per row")
    if not np.isfinite(x).all() or not np.isfinite(f0).all() or (f0 < 0).any():
        raise ValueError("expected finite samples and nonnegative pitch")
    centres = np.arange(120, len(x), 240)[f0 > 0]
    if not len(centres):
        return np.empty((0, 5))
    ticks = np.cumsum(np.interp(np.arange(len(x)), centres, f0[f0 > 0]) / 24000)
    out = np.empty((len(centres), 5))
    for start in range(0, len(centres), 128):
        group = centres[start:start+128]
        position = ticks[group, None] + np.arange(-1024, 1024) / 256.
        blocks = np.interp(position, ticks, x, left=0., right=0.).reshape(-1, 2, 4, 256)
        # + - + - projects onto a repeating change. Binomial weights
        # annihilate a quadratic trend in the cycle index.
        a, b, c, d = np.moveaxis(blocks, 2, 0)
        odd = (a - 3*b + 3*c - d) / 8
        even = (a + 3*b + 3*c + d) / 8
        power = (odd*odd).mean(-1)
        ref = (even*even).mean((1, 2)) + 1e-12
        both = (odd[:, 0] * odd[:, 1]).mean(-1)
        rms = 510 * np.sqrt(power.mean(1) / ref)
        coherent = 510 * np.sqrt(np.maximum(0., both) / ref)
        cosine = both / np.maximum(1e-16, np.sqrt(power[:, 0]*power[:, 1]))
        # For exact amplitude alternation the absolute odd waveform
        # follows the absolute carrier, even across a cycle boundary.
        norm = np.sqrt(power.mean(1) * ref)
        match = np.mean(abs(even*odd), axis=(1, 2)) / np.maximum(1e-16, norm)
        # Cross-fit the single boundary in a period. Use one four-cycle
        # group to locate the possible change of sign, the other to score
        # it. Normalizing by cross-power avoids counting unrelated noise
        # in both halves as part of a repeating signal.
        carrier = even.mean(axis=1)
        proj = odd * carrier[:, None, :]
        total = proj.sum(-1, keepdims=True)
        cuts = 2*np.cumsum(proj, axis=-1) - total
        chosen = np.argmax(abs(cuts), axis=2)
        ids = np.arange(len(group))
        score = []
        for j in (0, 1):
            a1 = cuts[ids, j, chosen[:, j]] / 256
            a2 = cuts[ids, 1-j, chosen[:, j]] / 256
            score.append(a1*a2)
        denom = both * np.mean(carrier**2, axis=1)
        fraction = np.divide(np.minimum(*score), denom,
                             out=np.zeros_like(denom), where=denom > 1e-24)
        agreement = np.sqrt(np.maximum(0., fraction))
        out[start:start+len(group)] = np.stack([rms, coherent, cosine, match, agreement], axis=1)
    return out


def scan(encode):
    report = []
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "control.wav"
        for pitch in (200, 300, 400):
            base = repeating(pitch)
            step = 24000 // pitch
            for shift in (0, step//4, step//2, 3*step//4, step):
                pcm = np.roll(base, shift)
                wavfile.write(path, 24000, pcm)
                packed = encode(path)
                codes = np.frombuffer(packed, dtype="u1", offset=16).reshape(-1, 52)
                pitch_rows = (codes[:, 0].astype(int) + 256 * codes[:, 1].astype(int)) / 32.
                active = np.flatnonzero(pitch_rows)
                keep = (active >= 12) & (active < 24)
                if keep.sum() != 12:
                    raise ValueError("unvoiced test centre")
                raw, detail = contrasts(cycles(pcm/32768., pitch_rows))
                if not np.array_equal(byte(raw[keep]), codes[12:24, 3]):
                    raise ValueError("encoder mismatch")
                x = across_phases(pcm/32768., pitch_rows)[keep]
                report.append(dict(
                    hz=pitch, shift=shift, rows=int(keep.sum()),
                    encoded=codes[12:24, 3].tolist(),
                    detail=byte(detail[keep]).tolist(),
                    paired=byte(x[:, 1]).tolist(),
                    similarity=float(x[:, 2].mean()),
                ))
    return report


if __name__ == "__main__":
    import json
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    try:
        from analysis import encode
    finally:
        sys.path.pop(0)
    print(json.dumps(scan(encode)))
