"""Timing leakage checks and a stronger, oracle constant baseline."""
import json,sys
from pathlib import Path
import numpy as np
from duration import load,fit,evaluate,measures,duration,features,rebuild,CUT
from tempo import sample,GRID
from path2 import pitch,frames


def check(src,out):
    data=load(src)
    rows=measures(data)
    models=fit(rows)
    test=[r for r in rows if r[0]>=CUT]
    target=np.array([r[1] for r in test])
    pred=np.array([duration(f,models,'curve') for _,_,f in test])
    err=abs(pred-target)*10
    simple=np.array([duration(f,models,'length') for _,_,f in test])
    diff=abs(simple-target)*10-err
    oracle=np.median(target)
    rng=np.random.default_rng(123)
    result=dict(oracle_constant_ms=float(oracle*10),oracle_mae=float(abs(target-oracle).mean()*10),
                shuffled_mae=float(np.mean([abs(rng.permutation(pred)-target).mean()*10 for _ in range(1000)])),
                vs_length=[int(sum(diff>0)),int(sum(diff==0)),int(sum(diff<0))],
                nontrivial_mae=float(err[target>=10].mean()),nontrivial_n=int(sum(target>=10)),
                drift_ms=int(np.max(abs(np.cumsum(pred-target)))*10),coarse={})
    for size in (5,9,17,33):
        changed=[]
        for start,x,t in data:
            if not pitch(x)[0]:
                continue
            y=sample(x)[1]
            g=GRID[::32//(size-1)]
            z=np.column_stack([np.interp(GRID,g,c) for c in y[::32//(size-1)].T])
            changed.append((start,int(t[-1])+1,dict(**features(z),count=len(x)-1)))
        result['coarse'][size]=evaluate(changed,fit(changed))['scores']['curve']['mae']
    # No voiced timestamp or duration can reach synthesis after calibration.
    scrub=[(None,x,None if pitch(x)[0] else t) for _,x,t in data]
    for k in ('fixed','curve','length'):
        raw,b=rebuild(scrub,models,k)
        assert raw==(out/(k+'.koe')).read_bytes()
        y=frames(raw)
        for i,(_,x,t) in enumerate(data):
            if not pitch(x)[0]:
                assert b[i+1]-b[i]==int(t[-1])+1
    print(result)
    (out/'checks.json').write_text(json.dumps(result,indent=2))


if __name__=='__main__':
    check(*map(Path,sys.argv[1:]))
