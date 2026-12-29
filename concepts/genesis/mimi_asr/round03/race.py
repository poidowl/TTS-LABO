"""Recognize only WAV features. No labels or prompts loaded for evaluation."""
import hashlib, math
from mixtures import *
def candidate(variant):
    if variant.startswith('base'):
        return get_simple(variant+'.npz'),None
    p=load(variant+'.npz')
    return model_of(p),p
def apply(model,p,f):
    if np.ptp(np.quantile(f['db'],[.10,.90]))<6:
        return {'hyp':[],'low':True}
    c=base_emissions(f,model)*6 if p is None else mixcost(f,p)
    result=outputs(model,c.astype(np.float64),6)
    total=sum(sum(s['phases'])+s['duration']+s['transition'] for s in result['segments'])+result['exit_cost']
    assert math.isclose(total,result['total'],abs_tol=1e-6)
    return dict(hyp=[s['symbol'] for s in result['segments']],low=False)
def compete(variant,part):
    started=time.time()
    m,p=candidate(variant)
    files=sorted(Path(part,'wavs').glob('*.wav'))
    assert len(files)>0
    result={}
    for i,fname in enumerate(files):
        f=load('feat/'+part+'/'+str(i)+'.npz')
        assert str(f['signature'])==hashlib.sha256(fname.read_bytes()).hexdigest()
        result[fname.name]=apply(m,p,f)
    Path(part+'-'+variant+'.json').write_text(json.dumps(result))
    print(variant,part,len(files),round(time.time()-started,3),flush=True)

if __name__=='__main__':
    methods=sys.argv[1].split(',')
    for part in sys.argv[2:]:
        for method in methods:compete(method,part)
