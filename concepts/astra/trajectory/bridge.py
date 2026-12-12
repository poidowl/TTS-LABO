"""KWP1 research IR. Voiced targets carry order only. Unvoiced frames stay timed."""
from pathlib import Path
import struct,sys
import numpy as np
from path2 import frames,pitch,runs
from tempo import GRID,predict,cues,sample
from duration import features

HEADER=struct.Struct('<4sHIIH')


def require(ok):
    if not ok:
        raise ValueError('KWP1 contract violated')


def select(x,cap,uniform=False):
    require(cap>=2)
    if len(x)<=cap:
        return x
    s,_=sample(x)
    if uniform:
        return x[np.rint(np.linspace(0,len(x)-1,cap)).astype(int)]
    # Split the chord whose interior departs most in pitch / band space.
    v=np.column_stack((48*np.log2(pitch(x)),np.maximum(x[:,np.r_[4:32,40:52]]*.5-95,-70)/np.sqrt(40)))
    keep=[0,len(x)-1]
    while len(keep)<cap:
        err=np.zeros(len(x))
        for a,b in zip(keep,keep[1:]):
            f=(s[a:b]-s[a])/max(s[b]-s[a],1e-12)
            err[a:b]=np.linalg.norm(v[a:b]-v[a]-f[:,None]*(v[b]-v[a]),axis=1)
        err[keep]=-1
        keep.append(int(err.argmax()))
        keep.sort()
    return x[keep]


def pack(parts):
    raw=bytearray(b'KWP1')
    for x in parts:
        raw.extend(struct.pack('<BH',int(pitch(x)[0]>0),len(x)))
        raw.extend(x.tobytes())
    return bytes(raw)


def parse(blob):
    require(blob[:4]==b'KWP1' and len(blob)>4)
    i=4
    prev=None
    while i<len(blob):
        require(i+3<=len(blob))
        flag,n=struct.unpack_from('<BH',blob,i)
        i+=3
        require(flag in (0,1) and prev!=flag and n and i+52*n<=len(blob))
        x=np.frombuffer(blob,'u1',52*n,i).reshape(n,52)
        require(np.all((pitch(x)>0)==flag))
        yield x
        i+=52*n
        prev=flag


def schedule(x,scale):
    if len(x)==1:
        return np.array([0])
    s,y=sample(x)
    span=max(len(x)-1,round(scale*features(y)['curve']))
    require(span<65535)
    u=s/s[-1] if s[-1] else np.linspace(0,1,len(x))
    z=np.interp(u,GRID,predict(cues(y),(1,.25,0)))
    # Round ideal arrivals, clamp to reserve one step per remaining target.
    t=[0]
    for i,w in enumerate(z[1:],1):
        t.append(min(span-(len(x)-1-i),max(t[-1]+1,round(w*span))))
    return np.array(t)


def vector(x):
    return np.column_stack((pitch(x).astype(np.int64),x[:,2:].astype(np.int64)))


def expand(x,t):
    if len(x)==1:
        return x
    v=vector(x)
    d=np.diff(v,axis=0)
    d[:,31:39]=(d[:,31:39]+128)%256-128
    w=np.diff(t)
    seg=np.repeat(np.arange(len(w)),w)
    j=(np.arange(t[-1])-t[seg])[:,None]
    n=w[seg,None]
    z=v[seg]+(2*j*d[seg]+n)//(2*n)
    z[:,31:39]%=256
    y=np.empty((t[-1]+1,52),'u1')
    y[:-1,:2]=z[:,0].astype('<u2').view('u1').reshape(-1,2)
    y[:-1,2:]=z[:,1:]
    y[-1]=x[-1]
    return y


def verify(blob,raw,trace):
    parts=list(parse(blob))
    y=frames(raw)
    require(len(trace)==len(parts))
    p=0
    for x,idx in zip(parts,trace):
        t=np.asarray(idx)
        require(t.shape==(len(x),) and t.dtype.kind in 'iu' and t[0]==0 and
                np.all(t[1:]>t[:-1]) and t[-1]<len(y)-p)
        z=y[p:p+t[-1]+1]
        require(np.array_equal(z[t],x))
        if not pitch(x)[0]:
            require(np.array_equal(z,x))
        else:
            # Independent check of every sample using a nearest-integer residual.
            v=vector(z)
            for a,b in zip(t,t[1:]):
                delta=v[b]-v[a]
                off=v[a:b]-v[a]
                delta[31:39]=(delta[31:39]+128)%256-128
                off[:,31:39]=(off[:,31:39]+128)%256-128
                r=2*((b-a)*off-np.arange(b-a)[:,None]*delta)
                require(np.all((-int(b-a)<r)&(r<=int(b-a))))
        p+=int(t[-1])+1
    require(p==len(y))


def compile_ir(blob,scale):
    require(np.isfinite(scale) and scale>0)
    chunks=[]
    trace=[]
    for x in parse(blob):
        voiced=pitch(x)[0]>0
        t=schedule(x,scale) if voiced else np.arange(len(x))
        trace.append(t.tolist())
        chunks.append(expand(x,t) if voiced else x)
    z=np.concatenate(chunks)
    raw=HEADER.pack(b'KOE1',2,24000,len(z)*240,240)+z.tobytes()
    verify(blob,raw,trace)
    return raw,trace


if __name__=='__main__':
    src,out=map(Path,sys.argv[1:])
    blob=pack(select(x,9) if pitch(x)[0] else x for x in runs(frames(src.read_bytes())))
    raw,_=compile_ir(blob,.18)
    out.with_suffix('.kwp').write_bytes(blob)
    out.with_suffix('.koe').write_bytes(raw)


def pool(parts,budget):
    """Divide the common budget by largest remaining chord error."""
    import heapq
    todo=[]
    keep={}
    values={}
    def push(i,a,b):
        if b<=a+1:
            return
        s,v=values[i]
        w=(s[a+1:b]-s[a])/max(1e-12,s[b]-s[a])
        err=np.linalg.norm(v[a+1:b]-v[a]-w[:,None]*(v[b]-v[a]),axis=1)
        j=int(err.argmax())
        heapq.heappush(todo,(-err[j],i,a,a+1+j,b))
    for i,x in enumerate(parts):
        if pitch(x)[0]:
            v=np.column_stack((48*np.log2(pitch(x)),np.maximum(x[:,np.r_[4:32,40:52]]*.5-95,-70)/np.sqrt(40)))
            values[i]=(sample(x)[0],v)
            keep[i]={0,len(x)-1}
            push(i,0,len(x)-1)
    remaining=budget-sum(map(len,keep.values()))
    require(remaining>=0)
    for _ in range(remaining):
        require(bool(todo))
        _,i,a,j,b=heapq.heappop(todo)
        keep[i].add(j)
        push(i,a,j)
        push(i,j,b)
    return [x[sorted(keep[i])] if i in keep else x for i,x in enumerate(parts)]
