"""Experimental relative paths for 24 kHz KOE1 v2. No external model."""
import struct
import numpy as np


def frames(raw):
    if len(raw)<68 or raw[:10]!=struct.pack('<4sHI',b'KOE1',2,24000) or raw[14:16]!=b'\xf0\0':
        raise ValueError('Expected KOE1 v2 24 kHz / 240')
    x=np.frombuffer(raw,'u1',offset=16).reshape(-1,52)
    if int.from_bytes(raw[10:14],'little')!=240*len(x):
        raise ValueError('Need whole frames')
    return x


def pitch(x):
    return x[:,0]+256.*x[:,1]


def runs(x):
    cuts=np.nonzero(np.diff(pitch(x)>0))[0]+1
    return np.split(x,cuts)


def knots(x,k,adaptive):
    if not adaptive or k==len(x):
        return np.linspace(0,len(x)-1,k).round().astype(int)
    # Rank interpolation errors in log pitch and linear band amplitudes.
    amp=10**((x[:,np.r_[4:32,40:52]]*.5-95)/20)
    features=np.column_stack((np.log(np.maximum(pitch(x),1))*2,
                              amp/np.maximum(.003,np.linalg.norm(amp,axis=1,keepdims=True))**.65))
    keep=[0,len(x)-1]
    err=np.zeros(len(x))
    def score(a,b):
        if b-a<=1:
            return
        t=np.arange(1,b-a)[:,None]/(b-a)
        diff=features[a+1:b]-(features[a]+t*(features[b]-features[a]))
        err[a+1:b]=(diff**2).sum(1)
    score(*keep)
    while len(keep)<k:
        err[keep]=-1
        i=int(err.argmax())
        j=np.searchsorted(keep,i)
        score(keep[j-1],i)
        score(i,keep[j])
        keep.insert(j,i)
    return keep


def encode(raw,stride=3,adaptive=True):
    if not isinstance(stride,int) or stride<1:
        raise ValueError('Positive integer stride required')
    out=bytearray(b'KTR1')
    for x in runs(frames(raw)):
        n=len(x)
        k=1+(n-1+stride-1)//stride
        idx=np.asarray(knots(x,k,adaptive))
        u=np.rint(idx*65535/max(n-1,1)).astype('<u2')
        out.extend(struct.pack('<HH',n,k)+u.tobytes()+x[idx].tobytes())
    return bytes(out)


def decode(data,stretch=1.):
    if data[:4]!=b'KTR1' or len(data)<=4 or not .25<=stretch<=4:
        raise ValueError('Expected KTR1 and stretch 0.25..4')
    p=4
    chunks=[]
    while p<len(data):
        n,k=struct.unpack_from('<HH',data,p)
        p+=4
        if not min(n,2)<=k<=n or not n:
            raise ValueError('Invalid knot count')
        u=np.frombuffer(data,'<u2',k,p).astype(float)/65535
        x=np.frombuffer(data,'u1',52*k,p+2*k).reshape(k,52)
        p+=54*k
        if u[0] or (k>1 and u[-1]!=1) or np.any(np.diff(u)<=0):
            raise ValueError('Invalid times')
        m=max(1,round(n*stretch))
        t=np.linspace(0,1,m)
        if stretch==1:
            u=np.rint(u*max(n-1,1))/max(n-1,1)
        y=np.empty((m,52),'u1')
        f=np.rint(np.interp(t,u,pitch(x))).astype('<u2')
        y[:,:2]=f.view('u1').reshape(-1,2)
        for j in range(2,52):
            v=x[:,j]
            if 32<=j<40:
                v=np.unwrap(v.astype(float),period=256)
            y[:,j]=np.rint(np.interp(t,u,v))%256
        chunks.append(y.tobytes())
    payload=b''.join(chunks)
    return struct.pack('<4sHIIH',b'KOE1',2,24000,240*(len(payload)//52),240)+payload
