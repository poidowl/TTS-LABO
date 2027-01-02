"""Rebuild from sparse targets alone. Reference timings are for calibration and scoring."""
from pathlib import Path
import sys,json
import numpy as np
from duration import load,CUT,features
from bridge import pool,pack,select,compile_ir,pitch,sample,frames,runs

src,ref,out=map(Path,sys.argv[1:])
data=load(src)
original=runs(frames((ref/'ref.koe').read_bytes()))
assert len(original)==len(data)
out.mkdir()
results={}
for tag,k in [('ends',2),('grid5',5),('pick5',5),('pick9',9),('full',65535),('pool5',586),('pool9',876)]:
    parts=[select(x,k,tag=='grid5') if pitch(x)[0] else u for (_,x,t),u in zip(data,original)]
    if tag.startswith('pool'):
        parts=pool(parts,k)
    train=[(x,t[-1]) for (a,_,t),x in zip(data,parts) if a+t[-1]<CUT and pitch(x)[0]]
    scale=float(sum(n for _,n in train)/sum(features(sample(x)[1])['curve'] for x,_ in train))
    path=out/(tag+'.kwp')
    path.write_bytes(pack(parts))
    raw,trace=compile_ir(path.read_bytes(),scale)
    (out/(tag+'.koe')).write_bytes(raw)
    (out/(tag+'.json')).write_text(json.dumps(dict(scale=scale,trace=trace)))
    err=[]
    forced=[]
    for (a,_,t),x,idx in zip(data,parts,trace):
        if a>=CUT and pitch(x)[0]:
            err.append(abs(t[-1]-idx[-1])*10)
            forced.append(idx[-1]-round(scale*features(sample(x)[1])['curve']))
    results[tag]=dict(scale=scale,points=sum(len(x) for x in parts if pitch(x)[0]),
                      seconds=len(frames(raw))/100,mae=float(np.mean(err)),p95=float(np.percentile(err,95)),
                      forced=sum(i>0 for i in forced),extra_ms=sum(forced)*10)
    print(tag,results[tag])
(out/'summary.json').write_text(json.dumps(results,indent=2))
