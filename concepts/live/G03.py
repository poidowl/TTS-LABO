"""G03: paired synthetic counterexample search. CUDA required. No voice data."""
import argparse, hashlib, json, time
from pathlib import Path
import numpy as np

SEED=812
N=100000
# Keep controls from LIVE ffad588. Proposed additions are local join costs.
KEYS=['continuity','pitch_weight','edge_shape','edge_turn','edge_dimension']
BASE=[[5,10,0,0,0],[1,10,0,0,0]]
METRICS=['shape','motion','attack','dimension_change']

def dimension(x):
    # Participation ratio of centered short trajectories in 12 bands.
    z=x-x.mean(-2,keepdims=True)
    g=z@z.swapaxes(-1,-2)
    return (z*z).sum((-1,-2))**2/np.maximum((g*g).sum((-1,-2)),1e-20)

def scenes(seed,n):
    # Ten six-frame units per scene, four synthetic takes per unit.
    r=np.random.default_rng(seed)
    t=np.arange(60)[None,:,None]
    f=np.arange(12)[None,None,:]
    phase=r.uniform(0,6,(n,1,1))
    attack=(t%6<2)&(r.random((n,10,1)).repeat(6,1)<.5)
    def contour(phi):
        return np.exp(.8*np.sin(.6*f+phi+.2*t)+.45*np.cos(.35*f-.08*t+phi)
                      +attack*(f/7-1))
    target=contour(phase)
    takes=[]
    pitch=[]
    for k in range(4):
        dev=r.normal(0,.32,(n,10,1))
        dev=np.repeat(dev,6,1)
        x=contour(phase+dev+r.normal(0,.16,(n,1,1)))
        x*=np.exp(r.normal(0,.08,x.shape)+r.normal(0,.13,(n,1,12)))
        takes.append(x)
        pitch.append(abs(dev[:,::6,0]*.11+r.normal(0,.025,(n,10))))
    norm=lambda z:z/np.maximum(np.linalg.norm(z,axis=-1,keepdims=True),1e-9)
    y=norm(target).reshape(n,10,6,12)
    x=norm(np.stack(takes,2)).reshape(n,10,6,4,12).swapaxes(2,3)
    h=np.stack(pitch,2)
    duration=r.integers(0,4,h.shape)*.32
    # Candidate features use only takes, guide pitch errors and duration.
    a,b=np.broadcast_arrays(x[:,:-1,:,None],x[:,1:,None,:])
    join=np.concatenate([a[...,-3:,:],b[...,:3,:]],axis=-2)
    length=lambda z:np.linalg.norm(z,axis=-1)
    jump=b[...,0,:]-a[...,-1,:]
    turn=length(jump-.5*((a[...,-1,:]-a[...,-2,:])+(b[...,1,:]-b[...,0,:])))
    dim=abs(dimension(join)-.5*(dimension(a)+dimension(b)))
    # Reference is used only for scoring the selected path.
    yjump=y[:,1:,0]-y[:,:-1,-1]
    refjoin=np.concatenate([y[:,:-1,-3:],y[:,1:,:3]],axis=2)
    refchange=dimension(refjoin)-dimension(y[:,:-1])
    shape=length(x-y[:,:,None]).mean(-1)
    motion=length(jump-yjump[:,:,None,None])
    mask=attack[:,6::6,0]
    onset=motion*mask[:,:,None,None]*9/np.maximum(1,mask.sum(1)[:,None,None,None])
    change=abs(dimension(join)-dimension(a)-refchange[:,:,None,None])
    return [z.astype('f') for z in (h,duration,length(jump),turn,dim,shape,motion,onset,change)]

def solve(p,data,gpu=False,individual=False):
    # Dynamic programming, carrying diagnostic sums on the cheapest path.
    h,d,j,t,v,s,m,a,q=data
    xp=torch if gpu else np
    w=[p[:,i,None,None,None] for i in range(5)]
    sw=1-xp.eye(4,device=p.device) if gpu else 1-np.eye(4,dtype='f')
    unary=d[None]+w[1]*h[None]
    cost=unary[:,:,0]
    score=s[None,:,0]+cost*0
    metrics=[score,cost*0,cost*0,cost*0]
    def take(z,i):
        return z.gather(2,i) if gpu else np.take_along_axis(z,i,axis=2)
    for k in range(9):
        c=cost[:,:,:,None]+w[0]*sw+w[2]*j[:,k]+w[3]*t[:,k]+w[4]*v[:,k]
        if gpu:
            cost,idx=c.min(dim=2)
        else:
            idx=c.argmin(2)
            cost=c.min(2)
        cost=cost+unary[:,:,k+1]
        metrics=[take(z,idx) for z in metrics]
        metrics[0]=metrics[0]+s[:,k+1]
        for u,z in enumerate((m,a,q),1):
            edge=z[None,:,k]
            if gpu: edge=edge.expand(len(p),-1,-1,-1)
            metrics[u]=metrics[u]+take(edge,idx[:,:,None,:])[:,:,0]
    idx=cost.argmin(2)[:,:,None]
    vals=[take(z,idx)[:,:,0]/(10 if u==0 else 9) for u,z in enumerate(metrics)]
    scores=xp.stack(vals,2)
    return scores if individual else scores.mean(1)

def main():
    global torch
    import torch
    start=time.monotonic()
    p=argparse.ArgumentParser()
    p.add_argument('--out',type=Path,default=Path('G03.json'))
    out=p.parse_args().out
    if out.exists(): raise FileExistsError(out)
    if not torch.cuda.is_available(): raise RuntimeError("CUDA required")
    # Locked G02 winner. Row 1 differs only in the dimension term.
    w=torch.tensor([[1.4871752262,34.8485031128,7.3636989594,7.5041747093,.7933761477]],device='cuda').repeat(2,1)
    w[1,4]=0.
    report=dict(id='G03',device=torch.cuda.get_device_name(),sha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                metric_order=METRICS,epsilon=1e-6,batch=192,weights=w.tolist(),numpy=np.__version__)
    counts=torch.zeros(5,dtype=torch.long,device='cuda')
    sums=torch.zeros(4,dtype=torch.float64,device='cuda')
    top=torch.empty((0,4),device='cuda')
    for k in range(512):
        seed=9000+k
        data=[torch.as_tensor(x,device='cuda') for x in scenes(seed,192)]
        on,off=solve(w,data,True,True)
        d=on-off
        if not torch.isfinite(d).all():raise ValueError("invalid")
        # Ignore scenes without attack, and count ties separately.
        valid=(on[:,2]+off[:,2])>0
        improved=valid & (d[:,3]<-1e-6)
        bad=improved & (d[:,2]>1e-6)
        good=improved & (d[:,2]<-1e-6)
        counts+=torch.stack([x.sum() for x in (valid,improved,bad,good,improved & ~(bad|good))])
        sums+=(d*valid[:,None]).sum(0,dtype=torch.float64)
        ids=torch.arange(192,device='cuda',dtype=torch.float32)
        rows=torch.stack((ids*0+seed,ids,d[:,2],d[:,3]),1)
        top=torch.cat([top,rows[bad]])
        top=top[top[:,2].argsort(descending=True,stable=True)[:3]]
        if (k+1)%16==0:
            elapsed=time.monotonic()-start
            n,m,b,g,t=counts.tolist()
            assert m==b+g+t
            report.update(status='complete' if k==511 else 'partial',seconds=elapsed,scenes=(k+1)*192,
                          attack_present=n,dimension_better=m,attack_worse=b,attack_better=g,attack_tie=t,
                          mean_on_minus_off=(sums/max(n,1)).tolist(),examples_seed_index_attack_dimension=top.tolist())
            tmp=out.with_suffix('.part')
            tmp.write_text(json.dumps(report,allow_nan=False))
            tmp.replace(out)
            if elapsed>420:break
    print(out.read_text())

if __name__=='__main__':main()
