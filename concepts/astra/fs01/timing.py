"""FS01 residual timing probe. Supply the pinned Neon codec and local mono PCM16 files."""
import argparse
import hashlib
from pathlib import Path
import subprocess

import numpy as np
from scipy.io.wavfile import read, write
from scipy.signal import resample_poly

CODEC_SHA256 = "90e065ed332eee23655265ba74d3e135f5cc7e153833de1e6dace591d559a0a5"
NODE = """
import fs from 'node:fs';
const {encodeFs01, decodeFs01} = await import(process.argv[1]);
const b = fs.readFileSync(0);
const x = new Float32Array(b.buffer, b.byteOffset, b.length / 4);
const score = encodeFs01(x, {perceptualWeight:true});
for (const opt of [{seed:108}, {seed:345}, {atomsOnly:true}]) {
  const y = decodeFs01(score, {residualScale:0.72, ...opt});
  fs.writeFileSync(1, Buffer.from(y.buffer, y.byteOffset, y.byteLength));
}
"""
windows = np.lib.stride_tricks.sliding_window_view


def bands(x):
    power = abs(np.fft.rfft(windows(x, 960)[::240] * np.hanning(960))) ** 2
    edges = np.geomspace(1 + 100/229, 1 + 11000/229, 26)
    pos = np.interp(1 + np.arange(481)*50/229, edges, np.arange(26))
    weights = np.maximum(0, 1 - abs(pos[:, None] - np.arange(1, 25)))
    return np.sqrt(power @ weights)


def dimension(f):
    block = windows(f, 20, axis=0)
    centered = block - block.mean(-1, keepdims=True)
    energy = np.linalg.svd(centered, compute_uv=False)**2
    return energy.sum(1)**2 / ((energy**2).sum(1) + 1e-30)


def corr(x, y):
    if x.size < 2 or not np.ptp(x) or not np.ptp(y):
        return np.nan
    return np.corrcoef(x, y)[0, 1]


def features(x):
    f = bands(x)
    level = np.linalg.norm(f, axis=1)
    return f, level, dimension(f), dimension(f / (level[:, None] + 1e-12))


def compare(x, ref, y):
    a, level, d, shape = ref
    b, _, dy, sy = features(y)
    active = level > .03*level.max()
    mid = active[10:10+len(d)]
    full = windows(active, 20).all(1)
    band_r = [corr(i[active], j[active]) for i, j in zip(a.T, b.T)]
    return [corr(x, y), np.median(band_r), corr(d[mid], dy[mid]), corr(shape[full], sy[full])]


def variants(x, codec):
    data = subprocess.check_output(
        ['node', '--input-type=module', '-e', NODE, codec.resolve().as_uri()],
        input=x.astype('<f4').tobytes())
    y, z, atoms = np.frombuffer(data, '<f4').reshape(3, len(x)).astype(float)
    residual = y - atoms
    out = dict(default=y, reseed=z, atoms=atoms, circular60=atoms+np.roll(residual, 2880))
    for ms in [10, 30, 60]:
        lag = ms*48
        out[f'zero{ms}'] = atoms + np.r_[np.zeros(lag), residual[:-lag]]
    return out


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('codec', type=Path)
    p.add_argument('wav', nargs='+', type=Path)
    p.add_argument('--listen', type=Path, help='new WAV file for first input only')
    args = p.parse_args()
    if hashlib.sha256(args.codec.read_bytes()).hexdigest() != CODEC_SHA256:
        p.error('codec differs from pinned version, see README')
    stats = {}
    print('input,condition,wave_r,band_r,dimension_r,shape_dimension_r')
    for index, path in enumerate(args.wav, 1):
        sr, raw = read(path)
        if raw.ndim != 1 or raw.dtype != np.int16 or sr not in (24000, 48000) or len(raw) < sr/5:
            p.error('expected mono PCM16, 24 or 48 kHz, at least 200 ms')
        x = resample_poly(raw / 32768., 48000//sr, 1)
        if not np.any(x):
            p.error('silent input')
        ref = features(x)
        takes = variants(x, args.codec)
        for name, y in takes.items():
            row = compare(x, ref, y)
            stats.setdefault(name, []).append(row)
            print(index, name, *np.round(row, 6), sep=',')
        if index == 1 and args.listen:
            seq = [x, takes['default'], takes['reseed'], takes['atoms'], takes['circular60']]
            samples = np.concatenate([np.r_[y*np.linalg.norm(x)/np.linalg.norm(y), np.zeros(19200)]
                                      for y in seq if np.any(y)])
            if len(samples) != 5*(len(x)+19200):
                p.error('silent take, cannot match levels')
            samples /= max(1, abs(samples).max()/.98)
            with args.listen.open('xb') as file:
                write(file, 48000, np.rint(samples*32767).astype('<i2'))
    for name, rows in stats.items():
        print('mean', name, *np.round(np.mean(rows, axis=0), 6), sep=',')


if __name__ == '__main__':
    main()
