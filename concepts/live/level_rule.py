"""Transparent vowel-level regression, fitted on source units only."""
import numpy as np
import maxi2 as mx
from mora_clock import boundaries

def level(rows):
    q=np.c_[rows[:,2:96:4],rows[:,96:]].astype(float)
    return 10*np.log10(np.maximum(1e-12,np.where(q>0,10**((q-210)/20),0).sum(1)))

def design(key,ctx):
    v=key[1]
    return np.array([1.,*(float(v==i) for i in 'ieou'),ctx[3],ctx[4],
                     bool(key[0]),ctx[2]-5.6],float)

def fit(bank,cuts):
    x=[];y=[]
    for key,pool in bank.items():
        if key[1] not in ('a','i','u','e','o'):continue
        for ctx,src,a,b,rows in pool:
            if not ctx[2] or (key[0] and (src,a) not in cuts):continue
            j=cuts[src,a][0] if key[0] else 0
            if j>=len(rows):continue
            x.append(design(key,ctx))
            y.append(np.median(level(rows[j:])))
    return np.linalg.lstsq(x,y,rcond=None)[0]

def apply(code,line,coef,selected):
    source={a:u[0] for a,b,u in selected}
    rows=mx.unpack(code).copy()
    cuts=dict(boundaries(line))
    gain=np.zeros(len(rows))
    for key,a,b,ctx in mx.grid(line):
        if a not in source or not source[a][2] or not ctx[2] or key[1] not in ('a','i','u','e','o'):continue
        if key[0] and a not in cuts:continue
        j=a+cuts.get(a,(0,0))[0]
        if b>len(rows) or j>=b:continue
        gain[j:b]=np.clip((design(key,ctx)-design(key,source[a]))@coef,-6,6)
    delta=np.rint(2*np.convolve(gain,[.25,.5,.25],'same'))[:,None]
    for q in (rows[:,2:96:4],rows[:,96:]):
        q[:]=np.where(q>0,np.clip(q+delta,1,255),0)
    return code[:16]+rows.tobytes()
