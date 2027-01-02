"""Matched run boundaries for clips of different durations. Local only."""
import json,random,sys
from pathlib import Path
import numpy as np
from scipy.io.wavfile import read
from listen import clip

old,out=map(Path,sys.argv[1:])
bounds=json.loads((out/'bounds.json').read_text())
labels=dict(ref='基準と同じ',steady='元の区間長＋一定速',astra='元の区間長＋Clock 01',
            fixed='一律100 ms＋Clock 01',length='軌道長＋Clock 01',curve='軌道長と曲がり＋Clock 01')
trials=[]
rng=random.Random(112)
for a,b in [(150,174),(174,198),(198,222),(222,246),(246,264),(264,278)]:
    sounds={}
    for key in labels:
        source=out if key in ('fixed','length','curve') else old
        rate,x=read(source/(key+'.wav'))
        t=bounds.get(key,bounds['ref'])
        assert rate==24000 and len(x)==240*t[-1]
        y=x[240*t[a]:240*t[b]].astype(float)
        y[:120]*=np.linspace(0,1,120)
        y[-120:]*=np.linspace(1,0,120)
        sounds[key]=y/np.sqrt(np.mean(y*y))
    gain=min(2100,30000/max(abs(y).max() for y in sounds.values()))
    order=list(labels)
    rng.shuffle(order)
    trials.append(dict(name='Talk',start=bounds['ref'][a]/100,order=order,
                       wav={k:clip(y*gain) for k,y in sounds.items()}))
page=Path(__file__).with_name('listen.html').read_text()
page=page.replace(page.split('const labels=')[1].split(';')[0],json.dumps(labels))
page=page.replace('L2 · TALK 01','CLOCK 02').replace('動きの要点をどこまで減らせる？','声の長さを軌道から決める')
page=page.replace('録音を初代 .koe に変換して再生した音','元の時計で軌道を再生した音').replace('音量は','時刻は基準音の位置です。同じ発話でも尺は変わります。音量は')
page=page.replace("play('base',","play('ref',").replace('trajectory-votes','duration-votes')
(out/'listen.html').write_text(page.replace('__DATA__',json.dumps(trials)))
