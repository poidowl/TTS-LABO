"""Bridge 02. Bound pitch and maximum per-band travel per 10 ms voiced step."""
import numpy as np
from bridge import parse,pitch,schedule,expand,verify,HEADER,require,frames,runs


def travel(x):
    a=np.abs(np.diff(x.astype(np.int64),axis=0))
    return np.column_stack((abs(np.diff(pitch(x))).astype(np.int64),
                            a[:,4:32].max(1),a[:,40:].max(1)))


def steps(raw):
    x=frames(raw)
    voiced=pitch(x)>0
    return travel(x)[voiced[1:]&voiced[:-1]]


def calibrate(raw,cut=2119):
    x=frames(raw)[:cut]
    voiced=pitch(x)>0
    d=travel(x)[voiced[1:]&voiced[:-1]]
    return np.maximum(1,np.percentile(d,95,axis=0,method='higher').astype(np.int64))


def retime(x,ideal,limits,mode):
    # The minimum number of integer intervals is exact for linear rounding.
    need=np.maximum(1,((travel(x)+limits-1)//limits).max(1))
    if mode=='extend':
        return np.r_[0,np.cumsum(np.maximum(need,np.diff(ideal)))]
    require(mode=='reuse')
    floor=np.r_[0,np.cumsum(need)]
    slack=max(0,ideal[-1]-floor[-1])
    # Preserve each ideal arrival when feasible, reserving all later minima.
    offset=np.maximum.accumulate(np.clip(ideal-floor,0,slack))
    return floor+offset


def compile_speed(blob,scale,limits,mode='reuse'):
    limits=np.asarray(limits)
    require(limits.shape==(3,) and limits.dtype.kind=='i' and
            np.all((limits>0)&(limits<=65535)) and np.isfinite(scale) and scale>0)
    chunks=[]
    trace=[]
    for x in parse(blob):
        if pitch(x)[0]:
            t=retime(x,schedule(x,scale),limits,mode)
            require(t[-1]<65535)
            chunks.append(expand(x,t))
        else:
            t=np.arange(len(x))
            chunks.append(x)
        trace.append(t.tolist())
    z=np.concatenate(chunks)
    raw=HEADER.pack(b'KOE1',2,24000,len(z)*240,240)+z.tobytes()
    verify(blob,raw,trace)
    require(np.all(steps(raw)<=limits))
    return raw,trace


def allocate(weights,lower,total):
    """Proportional water filling with integral lower bounds and exact sum."""
    weights=np.asarray(weights,float)
    lower=np.asarray(lower,dtype=np.int64)
    require(weights.shape==lower.shape and np.all(np.isfinite(weights)) and
            np.all(weights>0) and np.all(lower>=1) and isinstance(total,int))
    if total<sum(map(int,lower)) or (not len(weights) and total):
        raise ValueError(f'infeasible edge budget {total}, minimum {lower.sum()} over {len(weights)} edges')
    free=np.arange(len(weights))
    result=lower.copy()
    while len(free):
        shares=weights[free]*(total/weights[free].sum())
        lock=shares<lower[free]
        if not lock.any():
            rounded=np.floor(shares).astype(np.int64)
            order=np.argsort(rounded-shares,kind='stable')
            rounded[order[:total-int(rounded.sum())]]+=1
            result[free]=rounded
            break
        total-=int(lower[free[lock]].sum())
        free=free[~lock]
    return result


def timed(blob,scale,limits,total):
    """Take only an utterance-wide frame budget from the upstream planner."""
    require(type(total) is int and 1<=total<=12000 and np.isfinite(scale) and scale>0)
    limits=np.asarray(limits)
    require(limits.shape==(3,) and limits.dtype.kind=='i' and np.all((limits>0)&(limits<=65535)))
    parts=list(parse(blob))
    fixed=0
    weights=[]
    lower=[]
    for x in parts:
        if pitch(x)[0]:
            fixed+=1
            weights.extend(np.diff(schedule(x,scale)))
            lower.extend(np.maximum(1,((travel(x)+limits-1)//limits).max(1)))
        else:
            fixed+=len(x)
    spans=allocate(weights,lower,total-fixed)
    trace=[]
    chunks=[]
    p=0
    for x in parts:
        if pitch(x)[0]:
            t=np.r_[0,np.cumsum(spans[p:p+len(x)-1])]
            p+=len(x)-1
            chunks.append(expand(x,t))
        else:
            t=np.arange(len(x))
            chunks.append(x)
        trace.append(t.tolist())
    raw=HEADER.pack(b'KOE1',2,24000,total*240,240)+np.concatenate(chunks).tobytes()
    verify(blob,raw,trace)
    require(len(frames(raw))==total and np.all(steps(raw)<=limits))
    return raw,trace
