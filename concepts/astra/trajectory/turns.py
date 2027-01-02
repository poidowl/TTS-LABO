"""Within-voicing direction changes in five acoustic bands, no phoneme labels."""
from pathlib import Path
import sys,json
import numpy as np
from scipy.io.wavfile import read
from path2 import frames,pitch

BANDS=[150,750,1500,3000,6000,10500]


def levels(src,window=20):
    sr,x=read(src)
    assert sr==24000 and x.ndim==1 and x.dtype==np.int16
    n=window*24
    pad=(n-240)//2
    a=np.lib.stride_tricks.sliding_window_view(np.pad(x/32768.,pad),n)[::240]
    w=np.hanning(n)
    p=abs(np.fft.rfft(a*w))**2*2/(n*(w@w))
    f=np.fft.rfftfreq(n,1/sr)
    return np.maximum(-75,np.column_stack([
        10*np.log10(1e-12+p[:,(f>=lo)&(f<hi)].sum(1)) for lo,hi in zip(BANDS,BANDS[1:])]))


def records(y,voiced,h=2,threshold=2,relative=False):
    if relative:
        y=y-y.mean(1,keepdims=True)
    for a,b in np.flatnonzero(np.diff(np.r_[False,voiced,False])).reshape(-1,2):
        if b-a<4*h+5:
            continue
        i=np.arange(a+2*h,b-2*h)
        before=y[i-h]-y[i-2*h]
        left=y[i]-y[i-h]
        right=y[i+h]-y[i]
        after=y[i+2*h]-y[i+h]
        active=np.minimum(abs(left),abs(right))>=threshold
        turn=active&(left*right<0)
        straight=active&(left*right>0)
        # Each reversing band is paired with every other band, excluding itself.
        def other(x):
            return (x.sum(1,keepdims=True)-x)/(x.shape[1]-1)
        post=other(abs(after)-abs(right))
        pre=other(abs(before)-abs(left))
        simultaneous=other(abs(right)-abs(left))
        cos=(left*right).sum(1)/np.maximum(1e-9,np.linalg.norm(left,axis=1)*np.linalg.norm(right,axis=1))
        yield i,turn,straight,post,pre,simultaneous,cos


def analyse(rows):
    # Rotate entire destination response vectors together within each run.
    rng=np.random.default_rng(311)
    n=4999
    total=np.zeros((n+1,3))
    count=0
    for i,turn,straight,post,pre,at,cos in rows:
        v=np.stack([post,pre,at],axis=-1)
        score=np.array([(np.roll(v,j,axis=0)*turn[:,:,None]).sum((0,1)) for j in range(len(i))])
        total+=score[np.r_[0,rng.integers(len(i),size=n)]]
        count+=int(turn.sum())
    if not count:
        raise ValueError('No reversals')
    total/=count
    def stat(v):
        return [float(v[0]),float(v[1:].mean()),*map(float,np.percentile(v[1:],[2.5,97.5])),
                float(np.mean(v>=v[0]-1e-10))]
    i,t,s,post,pre,at,cos=[np.concatenate(z) for z in zip(*rows)]
    return dict(runs=len(rows),centers=len(i),turns=count,any=int(t.any(1).sum()),
                all=int(t.all(1).sum()),one_or_more_forward=int((t.any(1)&(cos>0)).sum()),
                straight=int(s.sum()),straight_post=float(post[s].mean()),
                same=stat(total[:,2]),later=stat(total[:,0]),reverse=stat(total[:,1]),
                asymmetry=stat(total[:,0]-total[:,1]))


if __name__=='__main__':
    src,base,out=map(Path,sys.argv[1:])
    out.mkdir()
    v=pitch(frames(base.read_bytes()))>0
    results={}
    for window,h,threshold,relative in [(20,2,2,False),(20,2,2,True),(10,2,2,False),(30,3,3,False)]:
        y=levels(src,window)
        assert len(y)==len(v)
        key=f'{window}-{h}-{threshold}-{relative}'
        results[key]={}
        for half,a,b in [('first',0,len(v)//2),('last',len(v)//2,len(v)),('both',0,len(v))]:
            r=analyse(list(records(y[a:b],v[a:b],h,threshold,relative)))
            results[key][half]=r
            print(key,half,r['turns'],*[np.round(r[k],3).tolist() for k in ('same','later','asymmetry')])
    (out/'turns.json').write_text(json.dumps(results,indent=2))
