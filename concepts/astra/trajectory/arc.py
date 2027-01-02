"""Separate acoustic arc length from the clock on a trusted KTR1 input."""
import struct
import sys
from pathlib import Path
import numpy as np
from path2 import decode, pitch


def distance(x):
    # Heuristic, not perceptually calibrated. Ignore low-level band flutter.
    db=x[:,np.r_[4:32,40:52]]*.5-95
    bands=np.diff(np.maximum(db,-70),axis=0)
    cents=1200*np.diff(np.log2(np.maximum(pitch(x),1)))
    phase=np.diff(x[:,32:40].astype(float),axis=0)
    phase=(phase+128)%256-128
    detail=np.diff(x[:,2:4].astype(float),axis=0)
    return np.sqrt(np.mean(bands**2,axis=1)+(cents/25)**2+
                   np.mean((phase/64)**2,axis=1)+np.mean((detail/64)**2,axis=1))


def anchors(s,t,tol):
    if tol==0:
        return np.arange(len(s))
    keep={0,len(s)-1}
    todo=[(0,len(s)-1)]
    while todo:
        a,b=todo.pop()
        if b-a<2:
            continue
        e=abs(np.interp(s[a:b+1],s[[a,b]],t[[a,b]])-t[a:b+1])
        if e[1:-1].max()>tol:
            i=a+1+int(e[1:-1].argmax())
            keep.add(i)
            todo.extend([(a,i),(i,b)])
    return sorted(keep)


def split(data,out):
    assert data[:4]==b'KTR1'
    p=4
    shape=bytearray()
    clocks={name:bytearray() for name in ('original','sparse','uniform')}
    while p<len(data):
        n,k=struct.unpack_from('<HH',data,p)
        t=np.rint(np.frombuffer(data,'<u2',k,p+4).astype(float)*(n-1)/65535)
        x=np.frombuffer(data,'u1',52*k,p+4+2*k).reshape(k,52)
        p+=4+54*k
        # Keep holds as repeated positions with distinct clock entries.
        s=np.r_[0,np.cumsum(distance(x))]
        shape.extend(struct.pack('<H',k)+x.tobytes())
        for name,tol in zip(clocks,[0,1,np.inf]):
            idx=anchors(s,t,tol)
            clocks[name].extend(struct.pack('<HH',n,len(idx)))
            clocks[name].extend(np.column_stack([idx,t[idx]]).astype('<u2').tobytes())
    (out/'voice.arc').write_bytes(shape)
    for name,clock in clocks.items():
        (out/(name+'.clock')).write_bytes(clock)


def join(shape,clock,warp=None):
    p=q=0
    samples=[]
    drift=[]
    while p<len(shape):
        k,=struct.unpack_from('<H',shape,p)
        x=np.frombuffer(shape,'u1',52*k,p+2).reshape(k,52)
        p+=2+52*k
        n,m=struct.unpack_from('<HH',clock,q)
        ids,t=np.frombuffer(clock,'<u2',2*m,q+4).reshape(m,2).T
        q+=4+4*m
        s=np.r_[0,np.cumsum(distance(x))]
        u=np.interp(np.arange(n),t,s[ids])
        if warp is not None and pitch(x)[0] and k>1:
            u=warp(x,s,n)
        # Resolve plateaus using the knot index along the clock.
        pos=np.interp(u,s,np.arange(k))
        hold=np.flatnonzero(np.diff(s)==0)
        if len(hold):
            for v in np.unique(s[hold]):
                mask=u==v
                lo,hi=np.flatnonzero(s==v)[[0,-1]]
                pos[mask]=np.clip(np.interp(np.arange(n)[mask],t,ids),lo,hi)
        y=np.empty((n,52),'u1')
        f=np.rint(np.interp(pos,np.arange(k),pitch(x))).astype('<u2')
        y[:,:2]=f.view('u1').reshape(-1,2)
        for j in range(2,52):
            v=x[:,j].astype(float)
            if 32<=j<40:
                v=np.unwrap(v,period=256)
            y[:,j]=np.rint(np.interp(pos,np.arange(k),v))%256
        samples.append(y.tobytes())
        times=np.interp(s,s[ids],t)
        times[ids]=t
        drift.extend(times)
    assert q==len(clock)
    payload=b''.join(samples)
    return struct.pack('<4sHIIH',b'KOE1',2,24000,len(payload)//52*240,240)+payload,np.array(drift)


if __name__=='__main__':
    src,out=map(Path,sys.argv[1:])
    out.mkdir()
    raw=src.read_bytes()
    split(raw,out)
    shape=(out/'voice.arc').read_bytes()
    print('shape bytes',len(shape))
    for name in ('original','sparse','uniform'):
        clock=(out/(name+'.clock')).read_bytes()
        koe,t=join(shape,clock)
        if name=='original':
            ref=t
            print('bytes differing from previous interpolation',sum(a!=b for a,b in zip(koe,decode(raw))))
        print(name,len(clock),len(t),np.percentile(abs(t-ref)*10,[50,95,100]))
        (out/(name+'.koe')).write_bytes(koe)
