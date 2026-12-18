"""G02-search. Synthetic path selection only. No audio, network or local assets.
python G02.py --device cuda --out G02.json
External limit 600 s including setup. Save JSON before stopping this runtime.
Resume with --resume and identical options. --device numpy for CPU checks.
"""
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

def solve(p,data,gpu=False):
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
    vals=[take(z,idx)[:,:,0].mean(1)/(10 if u==0 else 9) for u,z in enumerate(metrics)]
    return xp.stack(vals,1)

def main():
    global torch
    parser=argparse.ArgumentParser()
    parser.add_argument('--device',choices=['cuda','numpy'],required=True)
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--count',type=int,default=N)
    parser.add_argument('--resume',action='store_true')
    args=parser.parse_args()
    start=time.monotonic()
    if not 8<=args.count<=N: parser.error('count range 8..100000')
    gpu=args.device=='cuda'
    cfg=dict(id='G02-search',seed=SEED,device=args.device,count=args.count,
             sha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),numpy=np.__version__)
    if gpu:
        import torch
        if not torch.cuda.is_available(): parser.error('CUDA unavailable')
        cfg.update(gpu=torch.cuda.get_device_name(0),torch=str(torch.__version__),cuda=torch.version.cuda)
    report=dict(config=cfg,keys=KEYS,metrics=METRICS,next_id=0,top=[],sessions=0)
    out=args.out
    if args.resume:
        report=json.loads(out.read_text())
        if report['config']!=cfg: parser.error('checkpoint mismatch')
        if report['status']=='complete': return
    elif out.exists(): parser.error('use --resume or new output')
    report['sessions']+=1
    def save(status):
        report.update(status=status,last_session_s=time.monotonic()-start)
        tmp=out.with_name(out.name+'.part')
        tmp.write_text(json.dumps(report,allow_nan=False,indent=1))
        tmp.replace(out)
    save('initializing')
    train=scenes(SEED,96)
    dev=[torch.from_numpy(x).cuda() for x in train] if gpu else train
    # Permuted lattice with prime modulus; IDs are stable across batch sizes.
    def rules(first,last):
        if gpu:
            i=torch.arange(first,last,device='cuda')[:,None]
            arr=lambda x:torch.tensor(x,device='cuda')
        else:
            i=np.arange(first,last)[:,None]
            arr=np.asarray
        z=((i*arr([17389,46831,7753,359,51421])+SEED)%100003)
        z=z.float() if gpu else z.astype('f')
        return z/100003*arr([6.,35.,8.,8.,2.])+arr([0.,5.,0.,0.,0.])
    def host(x): return x.cpu().numpy() if gpu else x
    probe=rules(0,64)
    cpu=solve(host(probe),train)
    other=host(solve(probe,dev,gpu))
    err=np.max(abs(cpu-other),axis=0)
    report['crosscheck_max_abs']=err.tolist() if gpu else None
    if not np.allclose(cpu,other,rtol=2e-5,atol=2e-6):
        save('cpu_gpu_mismatch')
        raise SystemExit(3)
    base=solve(np.array(BASE,dtype='f'),train)
    scale=torch.from_numpy(base[0]).cuda() if gpu else base[0]
    report['control_train']=base.tolist()
    step=2048 if gpu else 128
    top=report['top']
    for i in range(report['next_id'],args.count,step):
        if time.monotonic()-start>450:
            save('paused')
            raise SystemExit(2)
        end=min(args.count,i+step)
        p=rules(i,end)
        values=solve(p,dev,gpu)
        loss=(values/scale).mean(1)
        ids=loss.argsort()[:12]
        for ix,params,score,val in zip(host(ids),host(p[ids]),host(loss[ids]),host(values[ids])):
            top.append(dict(id=i+int(ix),weights=params.tolist(),loss=float(score),train=val.tolist()))
        top.sort(key=lambda row:(row['loss'],row['id']))
        del top[12:]
        report['next_id']=end
        if gpu or i%(step*16)==0 or end==args.count:
            save('running')
            print(end,top[0]['loss'],flush=True)
    # Locked finalists. Never rerank by the independent evaluation scenes.
    hold=scenes(SEED+1,192)
    final=np.array(BASE+[r['weights'] for r in top],dtype='f')
    scores=solve(final,hold)
    report['controls']=BASE
    report['control_hold']=scores[:2].tolist()
    for row,val in zip(top,scores[2:]):
        row['hold']=val.tolist()
    save('complete')
if __name__=='__main__': main()
