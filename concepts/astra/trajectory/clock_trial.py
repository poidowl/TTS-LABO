from pathlib import Path
import struct, sys, json, itertools
import numpy as np
from tempo import sample,GRID,cues,predict
from arc import join
from path2 import pitch

def blocks(shape,clock):
    p=q=start=0
    while p<len(shape):
        k,=struct.unpack_from('<H',shape,p)
        x=np.frombuffer(shape,'u1',52*k,p+2).reshape(k,52)
        n,m=struct.unpack_from('<HH',clock,q)
        assert k==m
        t=np.frombuffer(clock,'<u2',2*m,q+4).reshape(m,2)[:,1].astype(float)
        yield start,x,t
        start+=n
        p+=2+52*k
        q+=4+m*4


def rows(shape,clock):
    for start,x,t in blocks(shape,clock):
        if not pitch(x)[0] or len(x)<3:
            continue
        s,y=sample(x)
        if s[-1]>0:
            yield start,cues(y),t[-1]*10,np.interp(GRID*s[-1],s,t)*10


def errors(rows,params,flip=False):
    for start,c,d,ref in rows:
        z=predict(c,params)
        if flip:
            z=1-z[::-1]
        yield (z*d-ref)[1:-1]


def fit(train):
    axis=[0,.5,1,2,3]
    gain=[0,.25,.5,1,1.5]
    center=[0,.5,1,1.5,2]
    def score(p):
        return np.abs(list(errors(train,p))).mean()
    return {key:min(itertools.product(*grid),key=score) for key,grid in {
        'steady':([0],[0],[0]),'bend':(axis,[0],[0]),'level':([0],gain,[0]),
        'middle':([0],[0],center),'astra':(axis,gain,center)}.items()}


def evaluate(rows,models):
    base=np.abs(list(errors(rows,models['steady']))).mean(1)
    report={}
    for tag,p in models.items():
        e=np.abs(list(errors(rows,p,tag=='reverse')))
        diff=base-e.mean(1)
        report[tag]=dict(params=p,mean=float(e.mean()),p95=float(np.percentile(e,95)),
                         wins=int(sum(diff>1e-6)),losses=int(sum(diff< -1e-6)),
                         worst_start=rows[diff.argmin()][0]/100)
    return report


def run(root,out):
    shape=(root/'voice.arc').read_bytes()
    clock=(root/'original.clock').read_bytes()
    data=list(rows(shape,clock))
    train=[r for r in data if r[0]+r[2]/10<2119]
    test=[r for r in data if r[0]>=2119]
    models=fit(train)
    models['reverse']=models['astra']
    report=dict(train=len(train),test=len(test),first=evaluate(train,models),last=evaluate(test,models))
    print(json.dumps(report,indent=1))
    out.mkdir()
    (out/'scores.json').write_text(json.dumps(report,indent=2))
    # Discard internal voiced timestamps before synthesis, even for holds.
    stripped=bytearray()
    for _,x,t in blocks(shape,clock):
        ids=[0,len(t)-1] if pitch(x)[0] and len(t)>1 else list(range(len(t)))
        stripped.extend(struct.pack('<HH',int(t[-1])+1,len(ids)))
        stripped.extend(np.column_stack((ids,t[ids])).astype('<u2').tobytes())
    (out/'stripped.clock').write_bytes(stripped)
    for tag,p in models.items():
        def warp(x,s,n):
            z=predict(cues(sample(x)[1]),p)
            if tag=='reverse':
                z=1-z[::-1]
            return np.interp(np.linspace(0,1,n),z,GRID)*s[-1]
        raw,_=join(shape,stripped,warp)
        if tag=='steady':
            assert raw==(root/'voiced.koe').read_bytes()
        (out/(tag+'.koe')).write_bytes(raw)
    (out/'ref.koe').write_bytes(join(shape,clock)[0])


if __name__=='__main__':
    run(*map(Path,sys.argv[1:]))
