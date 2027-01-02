import json,sys
from pathlib import Path
import numpy as np
from kick_trial import HERE
from experiment import spec
from mimi import verify,wav


def run(src,out):
    stats=json.loads((out/'sizes.json').read_text())
    base=wav(out/'base.wav')
    raw=wav(src)
    assert len(base)==len(raw)
    def score(y,x):
        a=spec(x)
        e=abs(spec(y)-a)[a>-65]
        return [float(e.mean()),float(np.percentile(e,95)),verify(y,x)['rules']['REF']['count']]
    print('L1 vs WAV',score(base,raw))
    stats['baseline']=score(base,raw)
    for tag,r in stats['variants'].items():
        y=wav(out/(tag+'.wav'))
        assert len(y)==len(raw)
        r['L1']=score(y,base)
        r['WAV']=score(y,raw)
        r['passed']=r['size']<=stats['raw']/2 and r['L1'][0]<=1 and r['L1'][2]==0
        print(tag,r['size'],np.round(r['L1'],3),np.round(r['WAV'],3),r['passed'])
    (out/'scores.json').write_text(json.dumps(stats,indent=2))


if __name__=='__main__':
    run(*map(Path,sys.argv[1:]))
