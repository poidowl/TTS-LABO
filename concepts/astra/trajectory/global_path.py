"""Spend a shared knot budget across runs, prioritizing loud band edges."""
import heapq
import struct
import numpy as np

from path2 import frames,pitch,runs


def shared(raw,stride):
    parts=runs(frames(raw))
    budget=sum(1+(len(x)-1+stride-1)//stride for x in parts)
    marks=[{0,len(x)-1} for x in parts]
    queue=[]

    def push(i,a,b):
        if b-a<=1:
            return
        x=parts[i][a:b+1]
        t=np.arange(1,b-a)[:,None]/(b-a)
        v=x[:,np.r_[4:32,40:52]]*.5-95
        pred=v[0]+t*(v[-1]-v[0])
        weight=np.clip((np.maximum(pred,v[1:-1])+82)/30,0,1)
        err=abs(pred-v[1:-1])*weight
        f=np.log2(np.maximum(1,pitch(x)))
        cents=1200*abs(f[1:-1]-f[0]-t[:,0]*(f[-1]-f[0]))
        score=err.max(1)+np.sqrt((err**2).mean(1))+.04*cents
        j=int(score.argmax())
        heapq.heappush(queue,(-score[j],i,a,a+1+j,b))

    for i,x in enumerate(parts):
        push(i,0,len(x)-1)
    for _ in range(budget-sum(map(len,marks))):
        _,i,a,j,b=heapq.heappop(queue)
        marks[i].add(j)
        push(i,a,j)
        push(i,j,b)
    out=bytearray(b'KTR1')
    for x,keep in zip(parts,marks):
        idx=np.array(sorted(keep))
        u=np.rint(idx*65535/max(len(x)-1,1)).astype('<u2')
        out.extend(struct.pack('<HH',len(x),len(idx))+u.tobytes()+x[idx].tobytes())
    return bytes(out)
