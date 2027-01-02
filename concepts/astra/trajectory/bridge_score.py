"""Compare spectra at equal fractional positions within corresponding runs."""
import sys,json
from pathlib import Path
import numpy as np
from bridge import frames,runs,pitch,parse,verify
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from experiment import spec
from mimi import wav

old,out=map(Path,sys.argv[1:])
summary=json.loads((out/'summary.json').read_text())
bounds={}
scores={}
for name in ['ref',*summary]:
    root=old if name=='ref' else out
    raw=(root/(name+'.koe')).read_bytes()
    if name!='ref':
        trace=json.loads((root/(name+'.json')).read_text())['trace']
        verify((root/(name+'.kwp')).read_bytes(),raw,trace)
    chunks=runs(frames(raw))
    b=np.cumsum([0]+list(map(len,chunks))).tolist()
    bounds[name]=b
    if name=='ref':
        ids=[i for i,x in enumerate(chunks) if b[i]>=2119 and pitch(x)[0]]
        assert len(ids)==65
    v=spec(wav(root/(name+'.wav')))
    assert len(v)==b[-1]
    def section(i):
        z=v[b[i]:b[i+1]]
        return np.column_stack([np.interp(np.linspace(0,len(z)-1,33),np.arange(len(z)),c) for c in z.T])
    x=np.array([section(i) for i in ids])
    if name=='ref':
        ref=x
        continue
    mask=ref>-65
    e=abs(x-ref)[mask]
    scores[name]=dict(mae=float(e.mean()),p95=float(np.percentile(e,95)))
    print(name,scores[name])
(out/'bounds.json').write_text(json.dumps(bounds))
(out/'audio.json').write_text(json.dumps(scores,indent=2))
