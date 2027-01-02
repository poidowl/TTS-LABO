import json,sys
from pathlib import Path
import numpy as np
from clock_trial import evaluate, rows
from path2 import frames,encode,pitch,runs
from arc import split
from tempo import sample,resample,GRID,cues,predict
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from experiment import spec
from mimi import wav,verify


def check(base,out):
    work=out/'dense'
    work.mkdir(exist_ok=True)
    split(encode(base.read_bytes(),1),work)
    data=list(rows((work/'voice.arc').read_bytes(),(work/'original.clock').read_bytes()))
    test=[r for r in data if r[0]>=2119]
    scores=json.loads((out/'scores.json').read_text())
    models={k:r['params'] for k,r in scores['last'].items()}
    dense=evaluate(test,models)
    for k,r in dense.items():
        print(k,len(test),round(r['mean'],3),r['wins'],r['losses'])
    # Reinsert arbitrary collinear samples without altering the curve.
    rng=np.random.default_rng(42)
    for x in runs(frames(base.read_bytes())):
        if not pitch(x)[0] or len(x)<3:
            continue
        s,y=sample(x)
        z=np.sort(np.r_[GRID,rng.random(81)])
        yy=np.column_stack([np.interp(z,GRID,c) for c in y.T])
        assert np.allclose(predict(cues(y),models['astra']),predict(cues(resample(z,yy)),models['astra']))
    ref=wav(out/'ref.wav')
    mask=pitch(frames((out/'ref.koe').read_bytes()))>0
    mask[:2119]=False
    b=spec(ref)
    active=(b>-65)&mask[:,None]
    audio={}
    for k in models:
        y=wav(out/(k+'.wav'))
        err=abs(spec(y)-b)[active]
        hits=verify(y,ref)['rules']['REF']['events']
        audio[k]=dict(mae=float(err.mean()),p95=float(np.percentile(err,95)),
                      flags=sum(bool(mask[e['peak_ms']//10]) for e in hits))
        print(k,audio[k])
    (out/'checks.json').write_text(json.dumps(dict(dense=dense,count=len(test),audio=audio),indent=2))


if __name__=='__main__':
    check(*map(Path,sys.argv[1:]))
