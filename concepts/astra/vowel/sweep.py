"""Post-hoc tradeoff grid. All twelve windows are now exploratory."""
import json
from pathlib import Path
import subprocess
import sys

import numpy as np
from scipy.io.wavfile import read

from talk import FIRST,LAST,HERE,distance
from study import frames,hz,pack,spec,swap
from mimi import verify

def sweep(src,root):
    x=read(src)[1]/32768.
    work=root/'probe'
    work.mkdir()
    subprocess.run(['node',HERE/'talk_donors.mjs',work,'grid'],check=True)
    folder=work/'clips'
    folder.mkdir()
    for path in work.glob('g-*.koe'):
        v=frames(path,2)
        v=v[hz(v)>0]
        d=v[len(v)//2-5:len(v)//2+5]
        for i in FIRST+LAST:
            m=frames(root/'context/control.koe',2)[i-20:i+30]
            sub=m[16:34]
            y=m.copy()
            y[16:34]=swap(sub,d,'shape')
            y[16:34,40:]=swap(sub,d,'air')[:,40:]
            (folder/f'{path.stem}_{i}.koe').write_bytes(pack(y))
    subprocess.run(['node',HERE.parent/'flight/render.mjs','render',folder],check=True)
    out={}
    for path in sorted(work.glob('g-*.koe')):
        scores=[]
        hits=0
        for i in FIRST+LAST:
            ref=x[(i-20)*240:(i+30)*240]
            y=read(folder/f'{path.stem}_{i}.wav')[1]/32768.
            take=slice(16*240,34*240)
            scores.append(distance(spec(ref[take])[4:14],y[take]))
            hits+=sum(180<=e['peak_ms']<320 for e in verify(y,ref)['rules']['REF']['events'])
        out[path.stem]=dict(mean=float(np.mean(scores)),hits=hits,worst=max(scores),errors=scores)
        print(path.stem,round(np.mean(scores),2),hits,round(max(scores),2))
    (root/'sweep.json').write_text(json.dumps(out,indent=2))

if __name__=='__main__':
    sweep(*map(Path,sys.argv[1:]))
