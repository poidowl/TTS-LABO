"""Build blinded paired trials on the longest twelve runs, fixed before voting."""
from pathlib import Path
import sys,random,json
import numpy as np
from scipy.io.wavfile import read
from listen import clip


def build(root):
    data=json.loads((root/'links.json').read_text())
    ids=sorted(range(len(data['intervals'])),key=lambda i:np.diff(data['intervals'][i])[0],reverse=True)
    rng=random.Random(7315)
    waves={p.stem:read(p)[1] for p in root.glob('3*.wav')}
    trials=[]
    for j,i in enumerate(ids[:12]):
        a,b=data['intervals'][i]
        for sign in 'pm':
            key='B' if j%3!=2 else 'A'
            trials.append((a,b,sign,key,'C'))
    for j in [12,13]:
        a,b=data['intervals'][ids[j]]
        trials.append((a,b,'p','A','A'))
    rng.shuffle(trials)
    rows=[]
    for a,b,sign,left,right in trials:
        sounds={}
        for tag in [left,right]:
            y=waves['3'+tag+sign][a*240:b*240].astype(float)
            y[:240]*=np.linspace(0,1,240)
            y[-240:]*=np.linspace(1,0,240)
            sounds[tag]=y/np.sqrt(np.mean(y*y))
        gain=min(2100,30000/max(abs(v).max() for v in sounds.values()))
        order=[left,right]
        rng.shuffle(order)
        rows.append(dict(start=a/100,end=b/100,sign=sign,order=order,
                         sounds=[clip(sounds[k]*gain) for k in order]))
    page=Path(__file__).with_name('link.html').read_text()
    (root/'listen.html').write_text(page.replace('__DATA__',json.dumps(rows)))


if __name__=='__main__':
    build(Path(sys.argv[1]))
