"""Match reversals to through-motions of similar magnitude within a voiced run."""
import json,sys
from pathlib import Path
import numpy as np
from turns import records,levels,frames,pitch


def control(y,v):
    groups=[]
    for i,t,s,*_ in records(y,v):
        l=abs(y[i]-y[i-2])
        r=abs(y[i+2]-y[i])
        pre=abs(y[i-2]-y[i-4])-l
        post=abs(y[i+4]-y[i+2])-r
        pairs=[]
        for u,j in zip(*np.where(t)):
            valid=np.flatnonzero(s[:,j])
            if not len(valid):
                continue
            cost=np.maximum(abs(l[valid,j]-l[u,j]),abs(r[valid,j]-r[u,j]))
            w=valid[cost.argmin()]
            if cost.min()>3:
                continue
            keep=~(t[u]|t[w])
            if keep.any():
                a,b=post[[u,w]][:,keep].mean(1)
                c,d=pre[[u,w]][:,keep].mean(1)
                pairs.append([a,b,a-b,(a-c)-(b-d)])
        if pairs:
            groups.append(np.array(pairs))
    sums=np.array([g.sum(0) for g in groups])
    counts=np.array([len(g) for g in groups])
    rng=np.random.default_rng(57)
    idx=rng.integers(len(groups),size=(4999,len(groups)))
    boot=sums[idx].sum(1)/counts[idx].sum(1)[:,None]
    return dict(runs=len(groups),pairs=int(counts.sum()),means=(sums.sum(0)/counts.sum()).tolist(),
                intervals=np.percentile(boot,[2.5,97.5],axis=0).tolist())


if __name__=='__main__':
    src,base,out=map(Path,sys.argv[1:])
    y=levels(src)
    v=pitch(frames(base.read_bytes()))>0
    result={}
    for k,z in [('raw',y),('shape',y-y.mean(1,keepdims=True))]:
        for key,sl in [('first',slice(None,2119)),('last',slice(2119,None)),('both',slice(None))]:
            r=control(z[sl],v[sl])
            result[k+'_'+key]=r
            print(k,key,r['pairs'],np.round(r['means'],2),np.round(r['intervals'],2))
    (out/'control.json').write_text(json.dumps(result,indent=2))
