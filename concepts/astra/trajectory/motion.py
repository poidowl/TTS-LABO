"""Bridge 03. Change only the motion between fixed KWP1 visits."""
import numpy as np
from bridge import expand,vector,pitch,parse,require,frames,runs
from speed import travel

MODES=('linear','stop','past','ahead','jerk')


def smooth(x,t,mode,limits=None):
    require(mode in MODES or mode in ("axis","halt"))
    t=np.asarray(t,dtype=int)
    require(len(x)==len(t) and t[0]==0 and np.all(np.diff(t)>0))
    base=expand(x,t)
    if mode=='linear' or len(base)==len(x):
        return base
    # Change pitch and 40 band levels only. Preserve attack, shimmer and phase.
    cols=np.r_[0,3:31,39:51]
    y=vector(x)[:,cols].astype(float)
    span=np.diff(t)
    slopes=np.diff(y,axis=0)/span[:,None]
    idx=np.repeat(np.arange(len(span)),span)
    u=((np.arange(t[-1])-t[idx])/span[idx])[:,None]
    a,b=y[idx],y[idx+1]
    line=a+(b-a)*u
    if mode=='stop':
        z=a+(b-a)*u**3*(10-15*u+6*u**2)
    elif mode in ('past','ahead','axis','halt'):
        # Same start tangent. Only ahead sees the target beyond this edge.
        start=np.vstack((slopes[0],(slopes[:-1]+slopes[1:])/2))
        # Hold the cubic and outer tangents fixed. Vary interior tangents only.
        if mode=='axis':
            start[1:]=np.where(slopes[:-1]*slopes[1:]<=0,0,start[1:])
        elif mode=='halt':
            start[1:]=0
        end=slopes if mode=='past' else np.vstack((start[1:],slopes[-1]))
        z=line+span[idx,None]*u*(1-u)*((1-u)*(start[idx]-slopes[idx])-u*(end[idx]-slopes[idx]))
    else:
        # Penalize third differences and deviations from linear interpolation.
        z0=np.vstack((line,y[-1]))
        d=np.diff(np.eye(len(z0)),n=3,axis=0)
        free=np.setdiff1d(np.arange(len(z0)),t)
        m=d[:,free]
        z=z0.copy()
        z[free]-=np.linalg.solve(m.T@m+.25*np.eye(len(free)),m.T@(d@z0))
        z=z[:-1]
    z=np.floor(.5+np.clip(z,np.minimum(a,b),np.maximum(a,b))).astype(np.int64)
    if limits is not None:
        # Keep enough room to reach the target under each speed limit.
        cap=np.repeat(np.array(limits,dtype=np.int64),[1,28,12])
        require(np.all(travel(x)<=span[:,None]*limits))
        for j in range(1,len(z)):
            remaining=t[idx[j]+1]-j
            lo=np.maximum(z[j-1]-cap,b[j]-remaining*cap)
            hi=np.minimum(z[j-1]+cap,b[j]+remaining*cap)
            z[j]=np.clip(z[j],lo,hi)
    out=base.copy()
    out[:-1,:2]=z[:,0].astype('<u2').view('u1').reshape(-1,2)
    out[:-1,4:32]=z[:,1:29]
    out[:-1,40:]=z[:,29:]
    require(np.array_equal(out[t],x))
    if limits is not None:
        require(np.all(travel(out)<=limits))
    return out


def make(blob,raw,trace,mode,limits=None):
    parts=list(parse(blob))
    old=runs(frames(raw))
    require(len(old)==len(parts)==len(trace))
    chunks=[]
    for x,v,t in zip(parts,old,trace):
        require(t[-1]+1==len(v) and np.array_equal(v[t],x))
        if pitch(x)[0]:
            v=smooth(x,t,mode,limits)
        chunks.append(v.tobytes())
    return raw[:16]+b''.join(chunks)
