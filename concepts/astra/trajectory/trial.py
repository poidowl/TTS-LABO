import json
import sys
import subprocess
from pathlib import Path

from global_path import shared
from path2 import encode,decode,frames,runs,pitch
import numpy as np

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from experiment import spec
from mimi import verify,wav


def fast(raw):
    energy=high=used=0
    for x in runs(frames(raw)):
        if len(x)<16 or not pitch(x)[0]:
            continue
        z=x[:,4:32]*.5
        z-=z.mean(1,keepdims=True)
        z-=z.mean(0)
        y=np.vstack([z,z[::-1]])
        power=abs(np.fft.fft(y,axis=0))**2/len(y)
        energy+=power.sum()
        high+=power[abs(np.fft.fftfreq(len(y),.01))>=12].sum()
        used+=len(x)
    return [used,float(100*high/energy) if energy else None]


def trial(src,ref,out):
    out.mkdir()
    raw=src.read_bytes()
    assert decode(encode(raw,1))==raw
    (out/'base.koe').write_bytes(raw)
    for step in (2,3,5):
        for adaptive in (False,True):
            tag=('path' if adaptive else 'grid')+str(step)
            path=out/(tag+'.ktr')
            path.write_bytes(encode(raw,step,adaptive))
            (out/(tag+'.koe')).write_bytes(decode(path.read_bytes()))
        path=out/f"shared{step}.ktr"
        path.write_bytes(shared(raw,step))
        path.with_suffix(".koe").write_bytes(decode(path.read_bytes()))
    (out/'slow.koe').write_bytes(decode((out/'shared3.ktr').read_bytes(),1.2))
    subprocess.run(['node',ROOT/'flight/render.mjs','render',out],check=True)
    x=wav(ref)
    base=wav(out/'base.wav')
    report={}
    for file in sorted(out.glob('*.koe')):
        if file.stem=='slow':
            continue
        y=wav(file.with_suffix('.wav'))
        size=(file if file.stem=='base' else file.with_suffix('.ktr')).stat().st_size
        row=dict(bytes=size,fft=fast(file.read_bytes()))
        for label,r in [('wav',x),('base',base)]:
            b=spec(r)
            err=np.abs(spec(y)-b)[b>-65]
            row[label]=[float(err.mean()),float(np.percentile(err,95)),verify(y,r)['rules']['REF']['count']]
        report[file.stem]=row
        print(file.stem,size,*[round(i,3) for i in row['fft']+row['wav']+row['base']])
    (out/'metrics.json').write_text(json.dumps(report,indent=2))


if __name__=='__main__':
    trial(*map(Path,sys.argv[1:]))
