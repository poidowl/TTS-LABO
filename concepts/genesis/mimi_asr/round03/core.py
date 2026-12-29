"""Branch-independent research model built on the MIMI ASR frontend. Times are 10 ms bins."""
from pathlib import Path
from features import spans,load,load_manifest
from mimi_phones import recognition as r,dsp
from mimi_phones.kana import reading
import numpy as np
from scipy.fft import dct
from scipy.ndimage import uniform_filter1d,gaussian_filter1d
from scipy.linalg import eigh
from scipy.special import logsumexp
from dataclasses import replace
import json,sys,time
def read(p):return json.loads(Path(p).read_text())
def raw(part):
    files=sorted(Path('feat',part).glob('*.npz'),key=lambda p:int(p.stem))
    assert files
    return [load(f) for f in files]
def ann(fs):
    return [spans(record,f) for record,f in zip(load_manifest('s480'),fs,strict=True)]
def normalize(x,act):
    return x-x[act].mean(0) if act.any() else x
def classic(f):
    return r.observations(dict(shape=f['shape'],periodicity=f['period'],rel_db=f['level']))
def cues(f,kind='power'):
    if kind=='classic':return classic(f)
    active=f['level']>-26
    z=f['mel']
    energy=np.log(np.maximum(z,1e-10)) if kind=='log' else np.power(z,1/15)
    ceps=dct(energy,axis=1,norm='ortho')[:,1:16]
    shape=dct(f['shape'],axis=1,norm='ortho')[:,1:11]
    x=normalize(np.column_stack([ceps,shape,f['period'],f['level']]),active)
    v=dsp._regression_delta(x)
    blocks=[x,v,dsp._regression_delta(v)]
    if kind in ('motion','motion_log'):
        # Envelope-change magnitudes at 10/30/60ms in eight spectral bands.
        levels=energy.reshape(len(x),8,4).mean(2)
        for width in (1,3,6):
            dy=gaussian_filter1d(levels,width,order=1,axis=0,mode='nearest')
            blocks.append(gaussian_filter1d(abs(dy),1,axis=0))
        blocks.append(np.log1p(f['flux']))
    return np.column_stack(blocks).astype('f')
def states(segments,labels):
    """3 phases per phone. Each short phone still gets one or two phases."""
    k={s:i*3 for i,s in enumerate(labels)}
    out=[]
    for row in segments:
        y=np.zeros(row[-1][2],dtype=np.int32)
        for s,a,b in row:
            u,v=divmod(b-a,3)
            p=a+u+(v>0);q=p+u+(v>1)
            y[a:p]=k[s];y[p:q]=k[s]+1;y[q:b]=k[s]+2
        out.append(y)
    return out

def grammar(seg):
    labels=sorted(set(s for row in seg for s,l,h in row))
    m=len(labels)
    counts=np.full((m,m),.025)
    durations={s:[] for s in labels}
    for row in seg:
        for s,l,h in row:durations[s].append(h-l)
        for a,b in zip(row,row[1:]):counts[labels.index(a[0]),labels.index(b[0])]+=1
    a=-np.log(counts/counts.sum(1)[:,None])
    pause=labels.index('_')
    a[pause,pause]=0.
    logs=[np.log(durations[s]) for s in labels]
    mean=np.array([x.mean() for x in logs]);std=np.array([x.std() for x in logs]).clip(.32,.75)
    d=np.arange(1,46)[:,None]
    dur=.75*((np.log(d)-mean)/std)**2-1
    dur[:2]=np.inf; dur[:,pause]=.5
    return r.Model(tuple(labels),None,None,None,None,a,dur,{},'full',6.)
def gaussian(x,y,k,shrink=25,ridge=.02,prior_x=None):
    # Sorted runs avoid scanning the dataset per state.
    idx=np.argsort(y,kind='stable')
    src=x[:len(y)][idx]
    ends=np.searchsorted(y[idx],np.arange(k+1))
    prior=np.cov((x if prior_x is None else prior_x).T)
    means=[];mat=[]
    for i in range(k):
        b=src[ends[i]:ends[i+1]]
        if not len(b):b=src[ends[i-i%3]:ends[i-i%3+1]]
        mean=b.mean(0)
        means.append(mean)
        diff=b-mean
        mat.append((diff.T@diff+shrink*prior)/(len(b)+shrink))
    mat=np.stack(mat)+ridge*np.eye(x.shape[1])
    return np.stack(means),np.linalg.inv(mat),np.linalg.slogdet(mat)[1]
def fastcost(x,gauss,nu=35):
    mu,p,det=gauss
    # Evaluate the expanded quadratic forms at once using the upper triangle.
    dim=x.shape[1]; a,b=np.triu_indices(dim)
    packed=(p[:,a,b]*(1+(a!=b))).astype('f')
    linear=-2*np.einsum('ij,ijk->ik',mu,p)
    bias=-.5*(linear*mu).sum(axis=1)
    v=np.ascontiguousarray(x,dtype='f')
    out=np.empty((len(v),len(mu)),dtype='f')
    for start in range(0,len(v),1024):
        h=v[start:start+1024]
        q=(h[:,a]*h[:,b]).T
        score=(packed@q).T+h@linear.astype('f').T+bias
        if nu:score=(nu+dim)*np.log1p(np.maximum(0,score)/nu)
        out[start:start+len(h)]=(score+det)*.5
    return out
def simple(fs,seg,shrink=10):
    model=grammar(seg)
    xs=[classic(f) for f in fs]
    all_x=np.vstack(xs)
    x=np.vstack([a[:s[-1][2]] for a,s in zip(xs,seg)])
    y=np.concatenate(states(seg,model.labels))
    sd=all_x.std(0).clip(1e-4)
    assert len(y)==len(x),(len(y),len(x))
    g=gaussian(x/sd,y,3*len(model.labels),shrink,.015,all_x/sd)
    return replace(model,scale=sd,means=g[0],precision=g[1],logdet=g[2])
def base_emissions(f,m):
    return fastcost(classic(f)/m.scale,(m.means,m.precision,m.logdet)).reshape(len(f['db']),-1,3)/6
def align(m,cost,ref,relative):
    """Viterbi alignment on the training transcript. Optional internal silence."""
    # Three states per phone, one for each optional pause.
    pa=m.labels.index('_')
    n=len(cost)
    indexes=np.array([m.labels.index(s) for s in ref])
    a=np.zeros((n,4*len(ref)+1))
    a[:,::4]=cost[:,pa,:].min(axis=1,keepdims=True)
    for j in range(3):a[:,j+1::4]=cost[:,indexes,j]
    a-=a.min(axis=1)[:,None]
    # Provide an independent cue for the low level at the edges of a recording.
    a[:,::4]+=np.clip((relative[:,None]+26)/8,-1.6,4.)
    a[:,4:-1:4]+=.6
    a[:,::4]=np.minimum(a[:,::4],np.maximum(0,(relative[:,None]+28)*.5))
    bp=np.zeros_like(a,dtype='int8')
    prev=np.full(a.shape[1],np.inf)
    prev[0:2]=0.
    jump=np.full(a.shape[1],np.inf)
    jump[5::4]=0
    jump[3::4]=2.5
    cand=np.full((3,len(prev)),np.inf)
    for i,row in enumerate(a):
        cand[0]=prev
        cand[1,1:]=prev[:-1]
        cand[1,4::4]+=1.6
        cand[2,2:]=prev[:-2]+jump[2:]
        bp[i]=cand.argmin(axis=0)
        prev=row+cand.min(axis=0)
    j=len(prev)-2+int(prev[-1]<prev[-2])
    if not np.isfinite(prev[j]):raise ValueError('too few frames')
    path=[]
    for i in range(n-1,-1,-1):
        sym='_' if j%4==0 else ref[j//4]
        key=2*(j//4)+(j%4!=0)
        if not path or path[-1][0]!=key:path.append([key,sym,i,i+1])
        else:path[-1][2]=i
        j-=int(bp[i,j])
    segments=[tuple(x[1:]) for x in path[::-1]]
    assert [s for s,_,_ in segments if s!='_']==ref
    return segments

def save_simple(m,filename):
    np.savez(filename,**{key:getattr(m,key) for key in ['scale','means','precision','logdet','transitions','durations','labels']})
def get_simple(filename):
    t=load(filename)
    return r.Model(tuple(t.pop('labels').tolist()),**t,provenance={},covariance='full',divisor=6.)
if __name__=='__main__':
    fs=raw('s480')
    seg=ann(fs)
    print('loaded',len(fs),flush=True)
    for k in [120,480]:
        m=simple(fs[:k],seg[:k])
        save_simple(m,f'base{k}.npz')
    print('training alignment',flush=True)
    refs=read('cvtrain/phones.json')
    aligned=[]
    for i,name in enumerate(sorted(refs)):
        f=load(f'feat/cvtrain/{i}.npz')
        c=base_emissions(f,m)
        aligned.append(align(m,c,refs[name],f['level']))
        if i%100==99:print(i+1,flush=True)
    Path('align.json').write_text(json.dumps(aligned))
