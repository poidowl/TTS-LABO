"""Repair Link 01 streams. References are used only for evaluation."""
import json,sys,subprocess
from pathlib import Path
import numpy as np
from relink import repair,frames,spans
from link_trial import HERE
from link_score import metrics,wav

root,out=map(Path,sys.argv[1:])
out.mkdir()
log={}
for delay in '13':
    for name in 'ABCD':
        for suffix in 'pm':
            key=delay+name+suffix
            raw=(root/(key+'.koe')).read_bytes()
            fixed,report=repair(raw)
            log[key]=report
            if name=='C':
                (out/(key+'.koe')).write_bytes(fixed)
base=(root/'base.koe').read_bytes()
fixed,log['base']=repair(base)
print('Clean changes',sum(bool(d) for a,b,d,g in log['base']))
(out/'decisions.json').write_text(json.dumps(log))
subprocess.run(['node',HERE.parent/'flight/render.mjs','render',out],check=True)
ref=wav(root/'base.wav')
regions=list(spans(frames(base)))
scores={}
for f in sorted(out.glob('*.wav')):
    rows=[]
    for source in (root,out):
        x=wav(source/f.name)
        assert len(x)==len(ref)
        rows.append(metrics(x,ref,regions))
    scores[f.stem]=np.array(rows).tolist()
    print(f.stem,[(round(float(z[:,2].mean()),3),int(z[:,4].sum())) for z in rows])
(out/'scores.json').write_text(json.dumps(dict(spans=regions,values=scores),indent=2))
