"""KOE1 shape ablation. Use tools/koe-fourier on PYTHONPATH."""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.fft import dct
from scipy.io.wavfile import read

import koe_fft as k

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from analysis import encode
from experiment import spec


def shape(x):
    return x - x.mean(axis=1, keepdims=True)


def active(d):
    level = np.maximum(*k.frame_levels(d))
    return (level > level.max()-35) & (d['f0'] > 0)


def basis(x):
    return np.linalg.svd(x - x.mean(0), full_matrices=False)[2]


def project(x, axes):
    return (x @ axes.T) @ axes


def describe(d):
    mask = active(d)
    stat, intern = k.vertical_section(d, mask)
    if not stat:
        raise ValueError("Need varying voiced frames")
    # Never close a silence gap by concatenating two runs for the temporal FFT.
    s = shape(d['erb'])
    energy = fast = used = 0
    for a, b in k.runs(mask, 16):
        z = s[a:b] - s[a:b].mean(0)
        mirror = np.vstack((z, z[::-1]))
        p = abs(np.fft.fft(mirror, axis=0))**2 / len(mirror)
        energy += p.sum()
        fast += p[abs(np.fft.fftfreq(len(p), 1/d['fs'])) >= 12].sum()
        used += len(z)
    return dict(frames=stat['frames'], rank90=stat['svd90'], rank95=stat['svd95'],
                fft_frames=used, fast_pct=round(100*float(fast/energy), 2) if energy else None)


def edit(raw, d, axes=None, slow=False, template=True):
    # Retain original per-frame level in the sum-of-band-powers convention.
    v = d['f0'] > 0
    s = shape(d['erb'])
    mean = s[active(d)].mean(0) if template else 0.0
    result = s.copy()
    if axes is not None:
        result = mean + project(s-mean, axes)
    if slow:
        for a,b in k.runs(v, 16):
            z = np.vstack((s[a:b], s[a:b][::-1]))
            t = np.fft.rfft(z, axis=0)
            t[np.fft.rfftfreq(len(z), 1/d['fs']) >= 12] = 0
            result[a:b] = np.fft.irfft(t, axis=0)[:b-a]
    def power(x):
        return 10*np.log10(np.sum(10**(x/10), axis=1, keepdims=True))
    out = result + power(d['erb']) - power(result)
    data = bytearray(raw)
    rows = np.frombuffer(data, 'u1', offset=16).reshape(-1,52)
    rows[v,4:32] = np.clip(np.rint((out[v]+95)*2), 0, 255)
    original = np.frombuffer(raw, 'u1', offset=16).reshape(-1,52)
    assert np.array_equal(rows[~v], original[~v])
    assert np.array_equal(rows[:, :4], original[:, :4])
    assert np.array_equal(rows[:, 32:], original[:, 32:])
    return bytes(data)


def render(folder, generate=False):
    subprocess.run(['node', HERE/'render.mjs', 'generate' if generate else 'render', folder], check=True)


def run(angel, talk, output):
    output.mkdir(parents=True, exist_ok=False)
    sources = {'Angel': angel, 'Talk': talk}
    direct, back = output/'direct', output/'back'
    direct.mkdir()
    back.mkdir()
    render(direct, True)
    report = {'direct': {}, 'back': {}, 'reference': {}, 'loop': {}, 'projection': {}}
    synthetics = []
    for path in sorted(direct.glob('*.koe')):
        d = k.read_koe(path)
        synthetics.append(shape(d['erb'][active(d)]))
        p = back/path.name
        p.write_bytes(encode(path.with_suffix('.wav')))
        report['direct'][path.stem] = describe(d)
        report['back'][path.stem] = describe(k.read_koe(p))
    data = {name: k.read_koe(path) for name,path in sources.items()}
    for name,d in data.items():
        if d['sr'] != 24000 or d['hop'] != 240 or d['version'] != 1 or d['trailing_bytes']:
            raise ValueError('Use 24 kHz Astra v1 at 10 ms')
        other = data['Talk' if name == 'Angel' else 'Angel']
        raw = sources[name].read_bytes()
        assert edit(raw, d) == raw
        report['reference'][name] = describe(d)
        folder = output/name
        folder.mkdir()
        (folder/'base.koe').write_bytes(raw)
        s = shape(d['erb'][active(d)])
        x = s - s.mean(0)
        other_s = shape(other['erb'][active(other)])
        axes = {'other': basis(other_s), 'resolver': basis(np.vstack(synthetics)),
                'fixed': dct(np.eye(28), axis=0, norm='ortho')[1:]}
        # Leave a 1 s buffer around the chronological split.
        index = np.flatnonzero(active(d))
        tr = s[index < d['n']//2-50]
        test = s[index >= d['n']//2+50] - tr.mean(0)
        results = report['projection'][name] = {}
        for method, vec in dict(axes, first=basis(tr)).items():
            z = test if method == 'first' else x
            results[method] = {r: round(100*float(1-np.sum((z-project(z,vec[:r]))**2)/np.sum(z*z)),2)
                               for r in [2,4,6,8,10,12,16,20,27]}
        for label, vec in [('other4',axes['other'][:4]), ('other8',axes['other'][:8]),
                           ('other12',axes['other'][:12]), ('fixed8',axes['fixed'][:8]),
                           ('resolver8',axes['resolver'][:8]), ('slow',None)]:
            (folder/(label+'.koe')).write_bytes(edit(raw,d,vec,label=='slow'))
        # No average voice template. DC is replaced by one scalar level per frame.
        results['plain'] = {}
        for r in (8,12,16):
            vec = axes['fixed'][:r]
            raw_out = edit(raw,d,vec,template=False)
            (folder/f'plain{r}.koe').write_bytes(raw_out)
            err = shape(k.parse_koe_bytes(raw_out)['erb'][active(d)]) - s
            results['plain'][r] = round(100*float(1-np.sum(err**2)/np.sum(x*x)),2)
        render(folder)
        loop = encode(folder/'base.wav')
        (back/(name+'.koe')).write_bytes(loop)
        report['loop'][name] = describe(k.parse_koe_bytes(loop))
        def levels(path):
            y = read(path)[1].astype(float)/32768
            return spec(y[:len(y)//240*240])
        ref = levels(folder/'base.wav')
        mask = active(d)[:len(ref),None] & (ref > -85)
        results['audio_mae_db'] = {p.stem:round(float(np.mean(abs(levels(p)-ref)[mask])),3)
                                  for p in sorted(folder.glob('*.wav'))}
    (output/'results.json').write_text(json.dumps(report, indent=2))


if __name__ == '__main__':
    run(*map(Path,sys.argv[1:]))
