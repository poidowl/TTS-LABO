"""Absolute second difference of direction participation ratio, in 1/s².
Columns are offsets 0,3,1,2,4 from the first style. For each style report
mean and peak magnitude averaged over matched moras then lines, plus
paired sentence wins for offset 3 and peak counts above baseline p90.
Tail refers to final two retained moras. Windows overlap across moras.
"""
import numpy as np
from bane_style import trajectory, mx, LINES, NEW_LINES

def accel(d,h):
    return (d[2*h:]-2*d[h:-h]+d[:-2*h])/(.01*h)**2

def probe(engine,texts,shared=False):
    results=[]
    for text in texts:
        group=[]
        for style in (69,72,70,71,73):
            q=engine.create_audio_query(text,69 if shared else style)
            grid=list(mx.grid(mx.ak.rows(q.accent_phrases)))
            d=trajectory(mx.ak.audio(engine.synthesis(q,style)))
            scores=[]
            for h in (3,2,4):
                t=np.arange(len(d)-2*h)+6+h
                acc=abs(accel(d,h))
                vals=[]
                for _,a,b,_ in grid:
                    v=acc[(t>=a)&(t<b)&np.isfinite(acc)]
                    vals.append([v.mean(),v.max()] if len(v)>=3 else [np.nan,np.nan])
                scores.append(vals)
            keys=[u[0] for u in grid]
            if group and keys!=first:raise ValueError('alignment')
            first=keys
            group.append(scores)
        results.append(np.array(group))
    for h,lag in enumerate((30,20,40)):
        paired=[]
        for r in results:
            a=r[:,h]
            paired.append(a[:,np.isfinite(a[:,:,0]).all(0)])
        allm=np.concatenate(paired,axis=1)
        avg=np.array([a.mean(1) for a in paired])
        print(shared,len(texts),lag,allm.shape[1],avg.mean(0).round(1).tolist(),(avg[:,1]>avg[:,0]).sum(0), (allm[:,:,1]>np.quantile(allm[0,:,1],.9)).sum(1),flush=True)
        if lag==30:
            for part in (slice(-2,None),slice(None,-2)):
                v=np.array([a[:,part].mean(1) for a in paired])
                print(part,v.mean(0).round(1).tolist(),(v[:,1]>v[:,0]).sum(0),flush=True)


if __name__=='__main__':
    engine=mx.ak.Engine()
    probe(engine,LINES)
    probe(engine,NEW_LINES)
    probe(engine,LINES,True)
