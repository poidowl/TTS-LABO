"""Screen a single rendered clip without access to a paired reference."""
import sys,json
from pathlib import Path
import numpy as np
from scipy.stats import rankdata


def detect(root):
    d=json.loads((root/'links.json').read_text())
    spans=np.array(d['intervals'])
    train=spans[:,1]<=2119
    test=spans[:,0]>=2119
    # Use the lower tenth of clean early L1 cosine as a review threshold.
    v={k:np.array(r) for k,r in d['values'].items()}
    cut=float(np.quantile(v['base'][train,0],.1))
    out=dict(cut=cut,n=int(test.sum()),base=int(sum(v['base'][test,0]<cut)))
    for delay in '13':
        def group(tags):
            return np.concatenate([v[delay+k+s][test] for k in tags for s in 'pm'])
        same,apart=group('AB'),group('CD')
        def auc(a,b):
            n=len(b)
            return float((rankdata(np.r_[a,b])[len(a):].sum()-n*(n+1)/2)/(n*len(a)))
        out[delay]=dict(count=len(same),false=int(sum(same[:,0]<cut)),hit=int(sum(apart[:,0]<cut)),
                        auc=[auc(sign*same[:,j],sign*apart[:,j]) for j,sign in enumerate([-1,1,1,1,1])])
    print(out)
    (root/'detect.json').write_text(json.dumps(out,indent=2))


if __name__=='__main__':
    detect(Path(sys.argv[1]))
