"""Independent, label-free output checks including decoding directly from input WAVs."""
from pathlib import Path
from features import features,load
from listen import listen
import json
p=load('mix-motion.npz')
assert p['A'].shape==(291,54)
assert len(p['labels'])==35 and len(p['index'])==105
for part in ['j3','cv3','v3','noise','j2','v2','controls']:
    cache=json.loads(Path(part+'-mix-motion.json').read_text())
    for name,item in cache.items():
        f=features(Path(part,'wavs',name))
        r=listen(f,p)
        assert item['low']==(r['status']=='low_contrast')
        assert item['hyp']==[s['symbol'] for s in r['segments']]
        assert all(s['hi']>s['lo'] and s['hi']-s['lo']<=45 for s in r['segments'])
        if not item['low']:
            assert sum(s['hi']-s['lo'] for s in r['segments'])==len(f['db'])
    print(part,len(cache),flush=True)
