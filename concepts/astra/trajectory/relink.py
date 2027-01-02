"""Blind estimation of opposing smooth time warps in Link 01 KOE1."""
import numpy as np
from link_trial import spans,frames,LOW,HIGH


def maps(n,d):
    t=np.arange(n)
    ramp=np.sin(np.pi*t/(n-1))**2
    ramp[[0,-1]]=0
    return [np.interp(t,t+w*d*ramp,t) for w in (1,-1)]


def estimate(x):
    # Only inspect neighboring channels on opposite sides of the split.
    t=np.arange(len(x))
    features=x[:,[21,22,47,48]].astype(float)*.5
    def cost(d):
        low,high=maps(len(x),d)
        e=np.column_stack([np.interp(low,t,features[:,j])-np.interp(high,t,features[:,j+1])
                           for j in (0,2)])
        return np.mean(abs(e-np.median(e,axis=0)))+.12*abs(d)
    grid=np.arange(-3,4)
    scores=[cost(d) for d in grid]
    k=int(np.argmin(scores))
    return int(grid[k]),float(scores[3]-scores[k])


def repair(raw,threshold=1.0):
    x=frames(raw)
    y=x.copy()
    info=[]
    for a,b in spans(x):
        d,gain=estimate(x[a:b])
        if gain<threshold:
            d=0
        info.append((a,b,d,round(gain,3)))
        if not d:
            continue
        for cols,u in zip((LOW,HIGH),maps(b-a,d)):
            for j in cols:
                y[a:b,j]=np.rint(np.interp(u,np.arange(b-a),x[a:b,j]))
    return raw[:16]+y.tobytes(),info


if __name__=='__main__':
    from pathlib import Path
    import sys
    src,out=map(Path,sys.argv[1:])
    data,report=repair(src.read_bytes())
    with out.open('xb') as f:
        f.write(data)
    print('Corrected',sum(bool(d) for _,_,d,_ in report),'of',len(report))
