"""Clock 02. Estimate voiced duration from 33 equally spaced acoustic states."""
from pathlib import Path
import json,struct,sys
import numpy as np
from clock_trial import blocks
from tempo import sample,predict,cues,GRID
from arc import join
from path2 import pitch

CUT=2119


def features(y):
    assert y.shape==(33,41)
    z=y.copy()
    z[:,1:]/=np.sqrt(40)
    length=np.linalg.norm(np.diff(z,axis=0),axis=1).sum()
    chord=np.linalg.norm(z[-1]-z[0])
    bend=cues(y)[0].mean()
    return dict(chord=chord,length=length,curve=length*(1+bend))


def load(root):
    shape=(root/'voice.arc').read_bytes()
    clock=(root/'original.clock').read_bytes()
    return list(blocks(shape,clock))


def measures(data):
    return [(start,int(t[-1])+1,dict(**features(sample(x)[1]),count=len(x)-1))
            for start,x,t in data if pitch(x)[0]]


def fit(rows):
    train=[r for r in rows if r[0]+r[1]<=CUT]
    target=np.array([r[1] for r in train])
    models={'fixed':float(np.median(target))}
    for key in ('chord','length','curve','count'):
        u=np.array([r[2][key] for r in train])
        models[key]=float((target-1).sum()/u.sum())
    return models


def duration(f,models,key):
    return max(1,round(models['fixed'] if key=='fixed' else 1+models[key]*f[key]))


def evaluate(rows,models):
    test=[r for r in rows if r[0]>=CUT]
    target=np.array([r[1] for r in test])
    result={}
    for k in models:
        pred=np.array([duration(f,models,k) for _,_,f in test])
        err=abs(pred-target)*10
        if k=='fixed':
            base=err
        result[k]=dict(mae=float(err.mean()),median=float(np.median(err)),
                       p95=float(np.percentile(err,95)),wins=int(sum(err<base)),
                       losses=int(sum(err>base)),total_s=float(pred.sum()/100),
                       worst=[test[err.argmax()][0]/100,int(target[err.argmax()]*10),int(pred[err.argmax()]*10)])
    return dict(n=len(test),target_s=float(target.sum()/100),scores=result)


def warp(x,s,n):
    z=predict(cues(sample(x)[1]),(1,.25,0))
    return np.interp(np.linspace(0,1,n),z,GRID)*s[-1]


def rebuild(data,models,key):
    shape=bytearray()
    clock=bytearray()
    bounds=[0]
    for _,x,t in data:
        if pitch(x)[0]:
            n=duration(features(sample(x)[1]),models,key)
            ids=[0,len(x)-1] if len(x)>1 else [0]
            times=[0,n-1] if len(x)>1 else [0]
        else:
            n=int(t[-1])+1
            ids=list(range(len(x)))
            times=t
        shape.extend(struct.pack('<H',len(x))+x.tobytes())
        clock.extend(struct.pack('<HH',n,len(ids)))
        clock.extend(np.column_stack([ids,times]).astype('<u2').tobytes())
        bounds.append(bounds[-1]+n)
    return join(shape,clock,warp)[0],bounds


def run(src,dense,out):
    data=load(src)
    rows=measures(data)
    models=fit(rows)
    report=dict(models=models,train=sum(a+n<=CUT for a,n,_ in rows),shared=evaluate(rows,models))
    other=measures(load(dense))
    report['dense_transfer']=evaluate(other,models)
    report['dense_recalibrated']=evaluate(other,fit(other))
    out.mkdir()
    bounds={'ref':[a for a,_,_ in data]+[sum(int(t[-1])+1 for _,_,t in data)]}
    for k in ('fixed','length','curve'):
        raw,bounds[k]=rebuild(data,models,k)
        (out/(k+'.koe')).write_bytes(raw)
    (out/'bounds.json').write_text(json.dumps(bounds))
    (out/'report.json').write_text(json.dumps(report,indent=2))
    print(models,report['train'])
    for k in ('shared','dense_transfer','dense_recalibrated'):
        d=report[k]
        print(k,d['n'],d['target_s'])
        for tag,r in d['scores'].items():
            print(tag,*[round(x,2) if isinstance(x,float) else x for x in r.values()])


if __name__=='__main__':
    run(*map(Path,sys.argv[1:]))
