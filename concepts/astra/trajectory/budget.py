"""Kana-only evaluation on the eight Flight lines and the Bridge example."""
import json,sys,subprocess
from pathlib import Path
import numpy as np
from bridge import pack,select,compile_ir
from speed import frames,runs,pitch,steps,calibrate,timed

here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent))
from experiment import spec
from mimi import wav

base,bridge,out=map(Path,sys.argv[1:])
out.mkdir()
limits=calibrate(base.read_bytes())
render=['node',here.parent/'flight/render.mjs']
subprocess.run([*render,'generate',out],check=True)
(out/'0.koe').write_bytes((bridge/'kana/legacy.koe').read_bytes())
results=[]
for i in range(9):
    ref=(out/f'{i}.koe').read_bytes()
    parts=runs(frames(ref))
    blob=pack(select(x,9) if pitch(x)[0] else x for x in parts)
    old=compile_ir(blob,.18)[0]
    if i==0:
        assert old==(bridge/'kana/compiled.koe').read_bytes()
    plain=timed(blob,.18,[65535]*3,len(frames(ref)))[0]
    new=timed(blob,.18,limits,len(frames(ref)))[0]
    row=dict(ref=len(frames(ref)))
    for key,raw in [('free',old),('plain',plain),('budget',new)]:
        (out/f'{i}_{key}.koe').write_bytes(raw)
        other=runs(frames(raw))
        assert len(parts)==len(other)
        errors=[10*abs(len(x)-len(y)) for x,y in zip(parts,other) if pitch(x)[0]]
        row[key]=dict(frames=len(frames(raw)),errors=errors,violations=int((steps(raw)>limits).any(1).sum()))
    print(i,row['ref'],[(r['frames'],round(np.mean(r['errors']),2)) for r in (row['free'],row['budget'])])
    results.append(row)
subprocess.run([*render,'render',out],check=True)


def bands(tag):
    b=spec(wav(out/(tag+'.wav')))
    p=0
    values=[]
    for x in runs(frames((out/(tag+'.koe')).read_bytes())):
        if pitch(x)[0]:
            values.append(np.column_stack([np.interp(np.linspace(0,len(x)-1,33),np.arange(len(x)),c)
                                            for c in b[p:p+len(x)].T]))
        p+=len(x)
    return np.array(values)


for i,row in enumerate(results):
    ref=bands(str(i))
    for k in ('free','plain','budget'):
        delta=abs(bands(f'{i}_{k}')-ref)[ref>-65]
        row[k]['band_mae']=float(delta.mean())
for k in ('free','plain','budget'):
    v=[r[k] for r in results[1:]]
    errors=np.concatenate([r['errors'] for r in v])
    print(k,len(errors),errors.mean(),np.mean([r['band_mae'] for r in v]),sum(r['violations'] for r in v))
(out/'budget.json').write_text(json.dumps(results,indent=2))
