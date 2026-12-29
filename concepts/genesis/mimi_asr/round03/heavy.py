"""Transparent multi-view semi-Markov phoneme reader. Training and scoring are separate."""
from core import *
def stack(f,kind):
    a=cues(f,kind)
    if kind=='classic':return a
    # Three time scales, 7 samples of the static side. Neighbouring 10 ms bins overlap.
    x=a[:,:29]
    t=np.arange(len(x))
    near=uniform_filter1d(x,3,axis=0,mode='nearest')
    return np.column_stack([a]+[near[(t+i).clip(0,len(t)-1)] for i in (-8,-5,-3,3,5,8)]).astype('f')
def lda(x,y,k,dim):
    n=len(x)
    # Fisher discriminant projection between phone phases, with a ridge on total scatter.
    centre=x.mean(0,dtype='d')
    sd=x.std(0,dtype='d').clip(1e-5)
    x-=centre.astype('f')
    x/=sd.astype('f')
    counts=np.bincount(y,minlength=k)
    mu=np.zeros((k,x.shape[1]))
    idx=np.argsort(y,kind='stable')
    bounds=np.searchsorted(y[idx],np.arange(k+1))
    for i in range(k):
        if counts[i]:mu[i]=x[idx[bounds[i]:bounds[i+1]]].mean(0,dtype='d')
    between=(mu.T*counts)@mu/n
    total=(x.T@x)/n+.007*np.eye(x.shape[1])
    val,vec=eigh(between,total)
    proj=vec[:,-dim:][:,::-1]
    final=proj/sd[:,None]
    return centre,final,(x@proj.astype('f')).astype('f')
def data_set():
    f=raw('s480')
    seg=ann(f)+read('align.json')
    f+=raw('cvtrain')
    return f,seg

def train_view(fs,seg,kind,dim=54):
    m=grammar(seg)
    k=3*len(m.labels)
    y=np.concatenate(states(seg,m.labels))
    x=np.vstack([stack(f,kind)[:row[-1][2]] for f,row in zip(fs,seg)]).astype('f')
    assert len(x)==len(y)
    if kind=='classic':
        center=np.zeros(x.shape[1]);a=np.diag(1/x.std(0));u=x@a
    else: center,a,u=lda(x,y,k,dim)
    mu,p,det=gaussian(u,y,k,40,.03)
    return dict(center=center,A=a,mu=mu,p=p,det=det,kind=np.array(kind),labels=np.array(m.labels),trans=m.transitions,dur=m.durations),u,y
def model_of(pack):
    return r.Model(tuple(pack['labels'].tolist()),None,None,None,None,pack['trans'],pack['dur'],{},'full',6.)
def project(f,pack):return (stack(f,str(pack['kind']))-pack['center'])@pack['A']
def cost(f,pack):
    u=project(f,pack)
    c=fastcost(u,(pack['mu'],pack['p'],pack['det']))
    return c.reshape(len(u),-1,3)
def outputs(m,c,div=6,insert=0,scale=1):
    if insert or scale!=1:
        d=m.durations.copy()
        d+=insert
        d[:,m.labels.index('_')]-=insert
        m=replace(m,durations=d,transitions=scale*m.transitions)
    return r.decode(m,(c-c.min(axis=(1,2),keepdims=True))/div)
def tokens(out):
    return [s['symbol'] for s in out['segments'] if s['symbol']!='_']
def edit(a,b):
    row=list(range(len(b)+1))
    for i,x in enumerate(a):
        n=[i+1]
        for j,y in enumerate(b):n.append(min(row[j]+(x!=y),row[j+1]+1,n[j]+1))
        row=n
    return row[-1]
def evaluate(model,arrays,panels):
    print('dev candidates',flush=True)
    for tau,bias,lang in [(6,0,1),(6,-1,1),(4,0,1),(4,-1,1),(8,-1,1),(5,0,1.6)]:
        scores=[]
        for part,cs in zip(panels,arrays):
            ref=read(part+'/phones.json')
            preds=[tokens(outputs(model,c,tau,bias,lang)) for c in cs]
            scores+= [sum(edit(ref[k],y) for k,y in zip(sorted(ref),preds)),sum(map(len,preds))]
        print(tau,bias,lang,*scores,flush=True)
if __name__=='__main__':
    F,S=data_set()
    print('loaded',len(F),flush=True)
    groups=['dev','multi']
    evals=[raw(p) for p in groups]
    for name in sys.argv[1:]:
        solo=name.startswith('solo')
        kind=name[4:] if solo else name
        start=time.time()
        pack,u,y=train_view(F[:480 if solo else None],S[:480 if solo else None],kind)
        print(name,round(time.time()-start,2),u.shape,flush=True)
        np.savez(name+'.npz',**pack)
        np.savez('projected-'+name+'.npz',u=u,y=y)
        arrays=[[cost(f,pack) for f in fs] for fs in evals]
        evaluate(model_of(pack),arrays,groups)
