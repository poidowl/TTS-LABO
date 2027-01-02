"""Private blind clock comparison using the trajectory panel."""
import json
import random
import sys
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read
from listen import clip

root=Path(sys.argv[1])
labels=dict(ref='基準と同じ',steady='一定速',astra='曲がり＋強さ',bend='曲がり',
            level='強さ',reverse='曲がり＋強さの時計を逆順に適用')
rng=random.Random(772)
trials=[]
for start in [21.5,27,33.5,36,39.38]:
    sounds={}
    for key in labels:
        rate,x=read(root/(key+'.wav'))
        assert rate==24000
        i=round(rate*start)
        y=x[i:i+3*rate].astype(float)
        sounds[key]=y/np.sqrt(np.mean(y*y))
    gain=min(2100,30000/max(abs(y).max() for y in sounds.values()))
    order=list(labels)
    rng.shuffle(order)
    trials.append(dict(name='Talk',start=start,order=order,
                       wav={k:clip(y*gain) for k,y in sounds.items()}))
page=Path(__file__).with_name('listen.html').read_text()
page=page.replace(page.split('const labels=')[1].split(';')[0],json.dumps(labels))
page=page.replace('L2 · TALK 01','CLOCK 01').replace('動きの要点をどこまで減らせる？','声の時計を聴き比べる')
page=page.replace('録音を初代 .koe に変換して再生した音','同じ軌道を元の時計で再生した音')
page=page.replace("play('base',","play('ref',").replace('trajectory-votes','clock-votes')
(root/'listen.html').write_text(page.replace('__DATA__',json.dumps(trials)))
