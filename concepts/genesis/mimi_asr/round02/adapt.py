"""Keep the same data, counter and costs. Model a wider range of resonance positions."""
from pathlib import Path
from dataclasses import replace
import numpy as np
from functools import lru_cache
from mimi_phones import recognition as r, dsp
from mimi_phones.bank import load_manifest
from scipy.interpolate import CubicSpline

def shift(shape,a):
    hz=dsp.ERB_CENTERS_HZ
    # Piecewise frequency warp fixed at the endpoints, linear up to 4k.
    target=hz+(a-1)*np.minimum(hz,4000*(hz[-1]-hz)/(hz[-1]-4000))
    return CubicSpline(hz,shape,axis=1)(target.clip(hz[0],hz[-1]))

def augment(rows,amount,source=r.measure):
    """For every frame, allow a small frequency warp either way.
    Average three equally weighted scatter estimates incl. between-means.
    Counts, shrinkage and durations stay fixed. No test labels used."""
    old=r.observations,r.measure
    try:
        r.measure=source
        r.observations=lambda f:old[0](dict(f,shape=shift(f['shape'],1-amount)))
        lo=r.train(rows)
        r.observations=lambda f:old[0](dict(f,shape=shift(f['shape'],1+amount)))
        hi=r.train(rows)
        r.observations=old[0]
        mid=r.train(rows)
    finally:
        r.observations,r.measure=old
    variants=[lo,mid,hi]
    mu=np.mean([m.means*m.scale for m in variants],axis=0)
    corrs=[]
    for m in variants:
        delta=m.means*m.scale-mu
        corrs.append(np.linalg.inv(m.precision)*np.outer(m.scale,m.scale)+delta[:,:,None]*delta[:,None,:])
    cov=np.mean(corrs,axis=0)/np.outer(mid.scale,mid.scale)
    return replace(mid,means=mu/mid.scale,precision=np.linalg.inv(cov),logdet=np.linalg.slogdet(cov)[1])

def pause(model):
    t=model.transitions.copy()
    j=model.labels.index('_')
    t[j,j]=0.
    return replace(model,transitions=t)

def soften(model,alpha):
    cov=np.linalg.inv(model.precision)
    tied=cov.reshape(-1,3,len(model.scale),len(model.scale)).mean(axis=1).repeat(3,axis=0)
    mix=(1-alpha)*cov+alpha*tied
    return replace(model,precision=np.linalg.inv(mix),logdet=np.linalg.slogdet(mix)[1])

def robust(model,features,dof=0):
    x=r.observations(features)/model.scale
    costs=[]
    for start in range(0,len(x),128):
        a=x[None,start:start+128,:]-model.means[:,None,:]
        q=((a@model.precision)*a).sum(axis=-1)
        if dof:q=(dof+x.shape[1])*np.log1p(q/dof)
        c=(q+model.logdet[:,None])/2
        costs.append((c-c.min(axis=0)).T.reshape(-1,len(model.labels),3))
    return np.concatenate(costs)/model.divisor

if __name__=='__main__':
    from tune import edits,norm
    import json
    train=load_manifest('training/120.jsonl')
    source=lru_cache(None)(r.measure)
    for amount in [0,.08,.16,.24]:
        model=augment(train,amount,source) if amount else r.train(train)
        for shrink,dof in [(0,0),(.45,0),(0,35),(.45,35)]:
            m=pause(soften(model,shrink) if shrink else model)
            def evaluate(part):
                n=0
                for fname,ref in sorted(json.loads(Path(part,'phones.json').read_text()).items()):
                    f=source(Path(part,'wavs',fname))
                    h=r.decode(m,robust(m,f,dof))
                    n+=edits(norm(ref),norm([s['symbol'] for s in h['segments']]))
                return n
            print(amount,shrink,dof,evaluate('dev'),evaluate('multi'),flush=True)
