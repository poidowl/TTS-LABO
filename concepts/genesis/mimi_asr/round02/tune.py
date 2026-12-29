from front import *
from functools import partial
import json
def edits(a,b):
    row=list(range(len(b)+1))
    for i,x in enumerate(a):
        n=[i+1]
        for j,y in enumerate(b):n.append(min(row[j]+(x!=y),row[j+1]+1,n[j]+1))
        row=n
    return row[-1]
def norm(a):
    return [p.lower() if p in ('I','U') else p for p in a if p!='_']
def trials():
    records=load_manifest(Path('training/120.jsonl'))
    cached=lru_cache(None)(measure)
    steps=[('shape',15),('shape',10),('raw',12),('mel',12),('mel',15)]
    for kind,n in steps:
        for cmvn in (False,True):
            feat=partial(features,kind=kind,n=n,norm=cmvn)
            model=fit(records,feat,cached)
            sums=[]
            for part in ('dev','multi'):
                refs=json.loads(Path(part,'phones.json').read_text())
                trials=[]
                for name,ref in sorted(refs.items()):
                    f=cached(Path(part,'wavs',name))
                    cost=r.emissions(model,feat(f))
                    trials.append([edits(norm(ref),norm(tokens(m,cost))) for m in (model,pause(model))])
                a=np.array(trials).sum(axis=0)
                sums.extend(a)
            print(kind,n,cmvn,*sums,model.precision.nbytes,flush=True)
if __name__=='__main__':trials()
