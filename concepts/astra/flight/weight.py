"""Measure and attenuate the two spectral directions used by gesture/angel.mjs weight(h)."""
import json
from pathlib import Path
import sys

import numpy as np
from study import active, k, shape, project, render


def directions():
    h = k.VOICED_HZ
    tilt = np.clip((h-750)/2000,0,1)
    mid = np.clip((h-850)/500,0,1)*np.clip((5500-h)/2200,0,1)
    return np.linalg.qr(shape(np.stack([tilt,mid])).T)[0].T


def inspect(raw, write=False):
    d = k.parse_koe_bytes(raw)
    sel = active(d)
    s = shape(d['erb'])
    x = s - s[sel].mean(0)
    w = project(x, directions())
    residual = (x-w)[sel]
    pct = round(100*float(np.sum(w[sel]**2)/np.sum(x[sel]**2)),2)
    rms = round(float(np.sqrt(np.mean(residual**2))),3)
    stats = dict(share_pct=pct, residual_rms_db=rms)
    if not write:
        return stats, None
    # Intervention only on the resolver. Keep the same measured per-frame level.
    v = d['f0']>0
    y = d['erb'][v] - .60*w[v]
    y += 10*np.log10(np.sum(10**(d['erb'][v]/10),1)/np.sum(10**(y/10),1))[:,None]
    out = bytearray(raw)
    rows = np.frombuffer(out, 'u1', offset=16).reshape(-1,52)
    rows[v,4:32] = np.clip(np.rint((y+95)*2),0,255)
    stats['new_rank90'] = k.vertical_section(k.parse_koe_bytes(out),sel)[0]['svd90']
    return stats, out


def run(root):
    folder = root/'attenuated'
    folder.mkdir()
    result = {}
    for source in sorted((root/'direct').glob('*.koe')):
        stats,out = inspect(source.read_bytes(),True)
        result[source.stem] = stats
        (folder/source.name).write_bytes(out)
    for name in ['Angel','Talk']:
        result[name] = inspect((root/name/'base.koe').read_bytes())[0]
    render(folder)
    (root/'weight.json').write_text(json.dumps(result,indent=2))
    print(result)


if __name__=='__main__':
    run(Path(sys.argv[1]))
