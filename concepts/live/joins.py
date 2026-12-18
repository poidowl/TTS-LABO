"""Compare joins on the same utterance. No teacher waveform at runtime."""
import numpy as np
import maxi2 as mx

def shape(frame):
    # 16 broad bands, amplitude-normalized, including FS01 residual energy.
    atoms=frame[:96].reshape(24,4).astype(float)
    hz=(atoms[:,0]+256*atoms[:,1])*.25
    edges=400*30**((np.arange(36)+.5)/36)-200
    bins=np.minimum(15,(4*np.log2(1+np.r_[hz,edges]/500)).astype(int))
    q=np.r_[atoms[:,2],frame[96:]]
    e=np.bincount(bins,weights=np.where(q>0,10**((q-210)/20),0),minlength=16)
    return np.sqrt(e/max(e.sum(),1e-15))

def optimize(data,bank,line,trace,penalty=.035,context=0.,*,edge_cost=None,selected=None):
    frames=mx.unpack(data).copy()
    chosen={r['output'][0]:r for r in trace}
    groups=[]
    for key,a,b,ctx in mx.grid(line):
        if a not in chosen:continue
        r=chosen[a]
        pool=bank[key]
        orig=next(u for u in pool if u[1]==r['source'] and u[2]==r['frames'][0])
        if not groups or groups[-1][-1][1]!=a:groups.append([])
        groups[-1].append((a,b,orig,pool,ctx))
    before=after=changes=count=0
    for group in groups:
        if len(group)<2:
            if selected is not None:selected.append(group[0][:3])
            continue
        prev=None
        history=[]
        old=0
        for j,(a,b,u,pool,ctx) in enumerate(group):
            # Protect adjacent spans from the same source and all pause edges.
            locked=(j>0 and group[j-1][2][1]==u[1] and group[j-1][2][3]==u[2]) or (
                j+1<len(group) and group[j+1][2][1]==u[1] and group[j+1][2][2]==u[3])
            options=[u]
            if not locked:
                base=mx.rank(u,ctx,b-a)
                near=[v for v in pool if v is not u and v[0][:2]==u[0][:2]
                      and abs(v[0][2]-u[0][2])<.06 and mx.rank(v,ctx,b-a)<=base+.65]
                options+=sorted(near,key=lambda v:mx.rank(v,ctx,b-a))[:5]
            spans=[]
            for v in options:
                rows=v[-1]
                spans.append(rows[np.floor((np.arange(b-a)+.5)*len(rows)/(b-a)).astype(int)])
            first=np.array([shape(s[0]) for s in spans])
            if prev is None:
                cost=np.zeros(len(spans))
                back=None
            else:
                jump=np.linalg.norm(prev[:,None]-first[None,:],axis=2)/np.sqrt(2)
                old+=jump[0,0]
                if edge_cost is not None:
                    jump=jump+edge_cost(history[-1][2],spans)
                candidates=cost[:,None]+jump
                back=candidates.argmin(axis=0)
                cost=candidates.min(axis=0)
            cost[1:]+=penalty
            if context and len(options)>1:
                cost[1:]+=context*np.array([max(0,mx.rank(v,ctx,b-a)-base) for v in options[1:]])
            history.append((a,b,spans,back,options))
            prev=np.array([shape(s[-1]) for s in spans])
        k=int(cost.argmin())
        count+=len(group)-1
        before+=old
        for a,b,spans,back,options in reversed(history):
            if selected is not None:selected.append((a,b,options[k]))
            frames[a:b]=spans[k]
            changes+=int(k!=0)
            if back is not None:k=int(back[k])
        for a,b,*_ in group[1:]:
            after+=np.linalg.norm(shape(frames[a-1])-shape(frames[a]))/np.sqrt(2)
    if edge_cost is None and after>before+1e-7:raise ValueError('join regression')
    return data[:16]+frames.tobytes(),[round(1000*x/max(1,count)) for x in (before,after)]+[count,changes]
