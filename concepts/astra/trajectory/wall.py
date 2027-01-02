"""Replay the KIK1 impulse history by per-axis distance triggers and rest waits."""
import lzma,struct,sys,subprocess
from pathlib import Path
import numpy as np
from kick import unpack,decode,HEADER


def put(out,n):
    while n>=128:
        out.append((n&127)|128)
        n>>=7
    out.append(n)


def get(stream):
    n=0
    for shift in range(0,63,7):
        b=next(stream)
        n|=(b&127)<<shift
        if b<128:
            return n
    raise ValueError('Oversized field')


def to_walls(blob):
    a,order,q,phase=unpack(blob)
    if order!=2:
        raise ValueError('Kick stream required')
    out=bytearray(a[:2].astype('<i4').tobytes())
    moving=waiting=0
    for axis in a.T:
        v=int(axis[1])
        start=0
        idx=np.flatnonzero(axis[2:])+2
        put(out,len(idx))
        for i in idx:
            dt=int(i)-1-start
            # The kick takes effect before moving from frame i-1 to i.
            put(out,abs(v)*dt if v else dt)
            dv=int(axis[i])
            put(out,2*dv if dv>0 else -2*dv-1)
            if v:
                moving+=1
            else:
                waiting+=1
            v+=dv
            start=int(i)-1
    return HEADER.pack(b'WAL1',len(a),2,q,phase)+lzma.compress(out,preset=3),moving,waiting


def replay(data):
    magic,n,order,q,phase=HEADER.unpack_from(data)
    if magic!=b'WAL1' or order!=2 or not 2<=n<=12000 or not 1<=q<=32 or not 1<=phase<=32:
        raise ValueError('Invalid header')
    engine=lzma.LZMADecompressor(memlimit=64<<20)
    buf=engine.decompress(data[HEADER.size:],max_length=2048+n*51*18)
    if not engine.eof or engine.unused_data:
        raise ValueError('Malformed tape')
    init=np.frombuffer(buf,'<i4',102).reshape(2,51)
    stream=iter(buf[408:])
    y=np.empty((n,52),'u1')
    for j in range(51):
        x,v=map(int,init[:,j])
        count=get(stream)
        if count>n-2:
            raise ValueError('Too many kicks')
        remaining=get(stream) if count else None
        for i in range(n):
            if j==0:
                if not 0<=x<65536:
                    raise ValueError('Pitch out of range')
                y[i,0]=x%256
                y[i,1]=x//256
            else:
                y[i,j+1]=x*phase%256 if 31<=j<39 else min(255,max(0,x*q))
            if i==n-1:
                break
            if remaining==0:
                z=get(stream)
                v+=-(z+1)//2 if z%2 else z//2
                count-=1
                remaining=get(stream) if count else None
            if remaining is not None:
                remaining-=abs(v) if v else 1
                if remaining<0:
                    raise ValueError('Unreachable wall')
            x+=v
        if count:
            raise ValueError('Missing trigger')
    if next(stream,None) is not None:
        raise ValueError('Trailing events')
    return struct.pack('<4sHIIH',b'KOE1',2,24000,n*240,240)+y.tobytes()


if __name__=='__main__':
    root=Path(sys.argv[1])
    dest=root/'walls'
    dest.mkdir(exist_ok=True)
    for name in ('exact','tight','mid','light'):
        blob=(root/(name+'.kik')).read_bytes()
        tape,m,w=to_walls(blob)
        path=root/(name+'.wal')
        path.write_bytes(tape)
        rec=replay(path.read_bytes())
        assert rec==decode(blob)==(root/(name+'.koe')).read_bytes()
        print(name,len(tape),m,w,m/(m+w))
        if name=='light':
            (dest/'light.koe').write_bytes(rec)
    subprocess.run(['node',Path(__file__).resolve().parents[1]/'flight/render.mjs','render',dest],check=True)
    assert (dest/'light.wav').read_bytes()==(root/'light.wav').read_bytes()
