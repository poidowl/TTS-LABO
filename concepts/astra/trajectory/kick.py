"""KIK1. One initial state, one initial velocity and signed velocity changes."""
import lzma,struct
import numpy as np
from path2 import frames,pitch

HEADER=struct.Struct('<4sIBBB')
PHASE=slice(31,39)


def impulse(x,q=1,phase=1,dead=0):
    # Coordinates in code units. Unwrap phase along its shortest signed arc.
    z=np.column_stack([pitch(x),x[:,2:]]).astype(np.int64)
    z[:,PHASE]=np.unwrap(z[:,PHASE],period=256,axis=0)
    step=np.full(51,q)
    step[0]=1
    step[PHASE]=phase
    u=(z+step//2)//step
    if dead<0:
        # Find a constant integer velocity inside the tolerance corridor.
        # Only change a component when its next unforced step would leave.
        bound=np.full(51,-dead)
        bound[0]=0
        lo=u-bound
        hi=u+bound
        for part in (slice(1,31),slice(39,51)):
            lo[:,part]=np.maximum(0,lo[:,part])
            hi[:,part]=np.minimum((255+q//2)//q,hi[:,part])
        v=u[1]-u[0]
        for i in range(2,len(u)):
            p=u[i-1]
            a,b=lo[i]-p,hi[i]-p
            kick=(v<a)|(v>b)
            open_axis=kick.copy()
            for j in range(2,min(9,len(u)-i+1)):
                left=np.maximum(a,-((p-lo[i+j-1])//j))
                right=np.minimum(b,(hi[i+j-1]-p)//j)
                open_axis &= left<=right
                if not open_axis.any():
                    break
                a[open_axis]=left[open_axis]
                b[open_axis]=right[open_axis]
            v[kick]=np.clip(u[i]-p,a,b)[kick]
            u[i]=p+v
    elif dead:
        # Coast while the predicted state remains in a tube around observation.
        v=u[1]-u[0]
        for i in range(2,len(u)):
            pred=u[i-1]+v
            coast=(abs(pred-u[i])<=dead)&(pred>=0)&(pred*step<=255)
            coast[PHASE]=False
            coast[0]=False
            u[i,coast]=pred[coast]
            v=u[i]-u[i-1]
    return u,step


def pack(a,order,q,phase):
    # Implicit event time and axis in a zero-filled stream, byte planes for XZ.
    body=np.where(a<0,-2*a-1,2*a).astype('<u4').view('u1').reshape(len(a),51,4).transpose(2,1,0).tobytes()
    return HEADER.pack(b'KIK1',len(a),order,q,phase)+lzma.compress(body,preset=3)


def encode(raw,q=1,phase=1,dead=0,order=2):
    x=frames(raw)
    if not (2<=len(x)<=12000 and 1<=q<=32 and 1<=phase<=32 and order in (0,1,2)):
        raise ValueError('Invalid configuration')
    u,_=impulse(x,q,phase,dead)
    a=u.copy()
    if order:
        a[1:]=np.diff(u,axis=0)
    if order==2:
        a[2:]=np.diff(a[1:],axis=0)
    return pack(a,order,q,phase)


def unpack(blob):
    magic,n,order,q,phase=HEADER.unpack_from(blob)
    if magic!=b'KIK1' or not (2<=n<=12000 and order<=2 and 1<=q<=32 and 1<=phase<=32):
        raise ValueError('Bad KIK1 header')
    engine=lzma.LZMADecompressor(memlimit=64<<20)
    data=engine.decompress(blob[HEADER.size:],max_length=n*204+1)
    if not engine.eof or engine.unused_data or len(data)!=n*204:
        raise ValueError('Bad KIK1 stream')
    a=np.frombuffer(data,'u1').reshape(4,51,n).transpose(2,1,0).copy().view('<u4').reshape(n,51)
    return np.where(a%2,-(a.astype(np.int64)+1)//2,a//2),order,q,phase


def recover(a,order,q,phase):
    u=a.copy()
    if order==2:
        u[1:]=np.cumsum(u[1:],axis=0)
    if order:
        u=np.cumsum(u,axis=0)
    if (u[:,0]<0).any() or (u[:,0]>65535).any():
        raise ValueError('Pitch out of range')
    x=np.empty((len(a),52),'u1')
    x[:,:2]=u[:,0].astype('<u2').view('u1').reshape(-1,2)
    x[:,2:]=np.clip(u[:,1:]*q,0,255)
    x[:,32:40]=(u[:,PHASE]*phase)%256
    return struct.pack('<4sHIIH',b'KOE1',2,24000,240*len(a),240)+x.tobytes()


def decode(blob):
    return recover(*unpack(blob))
