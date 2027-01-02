"""Make private A/B clips from a listener's Link 01 preferences."""
import sys,json,random
from pathlib import Path
import numpy as np
from scipy.io.wavfile import read,write
from listen import clip

src,out,votes=map(Path,sys.argv[1:])
log=json.loads((out/'scores.json').read_text())
rows=[]
ab=[]
scores=[]
for i,r in enumerate(json.loads(votes.read_text())['rows'],1):
    if r['pick'] not in (0,1) or 'C' not in r['order'] or r['order'][r['pick']]=='C':
        continue
    before='3C'+r['sign']+'.wav'
    chosen='3'+r['order'][r['pick']]+r['sign']+'.wav'
    a,b=round(r['start']*100),round(r['end']*100)
    idx=log['spans'].index([a,b])
    scores.append(np.array(log['values'][before[:-4]])[:,idx])
    sounds=[]
    for path in [src/before,out/before,src/chosen,src/'base.wav']:
        sr,x=read(path)
        assert sr==24000
        y=x[240*a:240*b].astype(float)
        y[:240]*=np.linspace(0,1,240)
        y[-240:]*=np.linspace(1,0,240)
        sounds.append(y/np.sqrt(np.mean(y*y)))
    gain=min(2100,30000/max(abs(v).max() for v in sounds))
    sounds=[v*gain for v in sounds]
    rows.append(dict(q=i,start=a/100,sounds=[clip(y) for y in sounds]))
    ab.extend([sounds[0],np.zeros(6000),sounds[1],np.zeros(14400)])
if not rows:
    raise ValueError('No C rejections')
write(out/'before-after.wav',24000,np.rint(np.concatenate(ab[:-1])).astype('<i2'))
print('MAE',np.mean(scores,axis=0)[:,2],'REF',np.sum(scores,axis=0)[:,4])
rng=random.Random(941)
sides=[j%2 for j in range(len(rows))]
rng.shuffle(sides)
for r,side in zip(rows,sides):
    r['side']=side
rng.shuffle(rows)
page=Path(__file__).with_name('relink.html').read_text()
(out/'listen.html').write_text(page.replace('__DATA__',json.dumps(rows)))
