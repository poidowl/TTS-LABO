"""Paired recognition experiment. No evaluation text enters the search."""
from adapt import *
from mimi_phones.bank import check_no_split_leakage
from mimi_phones.kana import reading
import json
import sys
from math import isclose

def run(names):
    rows=load_manifest(Path('training/120.jsonl'))
    cached=lru_cache(None)(r.measure)
    baseline=r.train(rows)
    wide=augment(rows,.08,cached)
    cached.cache_clear()
    models={'base':baseline,'warp':wide}
    for part in names:
        out={}
        for path in sorted(Path(part,'wavs').glob('*.wav')):
            check_no_split_leakage({'provenance':baseline.provenance},[{'resolved_wav_path':path}])
            f=r.measure(path)
            assert np.ptp(np.quantile(f['db'],[.1,.9]))>=6 or part=='controls'
            result={}
            for k,m in models.items():
                for dof in (0,35):
                    if k=='warp' and dof==0 and part in ['dev']:continue
                    label=k+('-t' if dof else '')
                    cost=robust(m,f,dof)
                    if not dof: assert np.allclose(cost,r.emissions(m,r.observations(f)))
                    for p,t in (('',m),('-pause',pause(m))):
                        if part=='controls':
                            g=r.recognize(t,f)
                            assert g['status']=='low_contrast'
                            seq=[]
                        else:
                            g=r.decode(t,cost)
                            assert isclose(sum(sum(u['phases'])+u['duration']+u['transition'] for u in g['segments'])+g['exit_cost'],g['total'],abs_tol=1e-6)
                            seq=[s['symbol'] for s in g['segments']]
                        result[label+p]=seq
            if part in ['fresh','confirm','multi','dev']:
                old=json.loads(Path(part).resolve().with_name(part+'-120.json').read_text())[path.name]
                assert result['base']==[s['symbol'] for s in old['segments']]
            out[path.name]=result
        Path(part+'-trial.json').write_text(json.dumps(out))
        print(part,len(out),flush=True)
if __name__=='__main__':run(sys.argv[1:])
