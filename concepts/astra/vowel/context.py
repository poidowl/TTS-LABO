"""Audition the Talk-only swaps in context; no WAV splices."""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read

from talk import FIRST, LAST, HERE, distance
from study import frames, pack, spec
from mimi import verify


def build(src,root):
    x=read(src)[1]/32768.
    folder=root/'context'
    folder.mkdir()
    m=frames(root/'source.koe',1).copy()
    a=m[:,40:]
    offset=np.array(json.loads((root/'offset.json').read_text()))
    a[:]=np.where(a,np.clip(np.rint(a+offset*2),1,255),0)
    labels=['control','originalBoth','previousBoth','plusair','shelf15','soft']
    for mode in labels:
        y=m.copy()
        for i in FIRST+LAST:
            r=frames(root/'windows'/f'{i}_{mode}.koe',2)
            y[i:i+10]=r[4:14]
        assert np.array_equal(y[:,:4],m[:,:4]) and np.array_equal(y[:,32:40],m[:,32:40])
        (folder/(mode+'.koe')).write_bytes(pack(y))
    subprocess.run(['node',HERE.parent/'flight/render.mjs','render',folder],check=True)
    report={}
    for mode in labels:
        y=read(folder/(mode+'.wav'))[1]/32768.
        assert len(x)==len(y)
        scores={}
        for i in FIRST+LAST:
            z=slice((i-4)*240,(i+14)*240)
            scores[i]=distance(spec(x[z])[4:14],y[z])
        means=[float(np.mean([scores[i] for i in ids])) for ids in (FIRST,LAST)]
        events=verify(y,x)['rules']['REF']['events']
        hits=[t['peak_ms'] for t in events if any(-20<=t['peak_ms']-i*10<120 for i in FIRST+LAST)]
        report[mode]=dict(means=means,errors=scores,nearby_ref_ms=hits)
        print(mode,means,len(hits),[round(scores[i],2) for i in LAST])
    (root/'context.json').write_text(json.dumps(report,indent=2))


if __name__=='__main__':
    build(*map(Path,sys.argv[1:]))
