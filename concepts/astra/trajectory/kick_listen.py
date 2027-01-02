"""Blind excerpts from the same WTW, including a replay from a wall file."""
import json,sys,random
from pathlib import Path
import numpy as np
from scipy.io.wavfile import read
from listen import clip

src,root=map(Path,sys.argv[1:])
names=dict(base='L1 と同じ',mid='KIK1 標準',tight='KIK1 惰性あり',light='WAL1 軽量',
           far='KIK1 惰性強め・目標外',original='入力 WAV')
trials=[]
rng=random.Random(872)
for t in [0,12,21.5,29,36,39.38]:
    sounds={}
    for k in names:
        path=src if k=='original' else root/('walls/light.wav' if k=='light' else k+'.wav')
        sr,x=read(path)
        assert sr==24000
        i=round(t*sr)
        y=x[i:i+3*sr].astype(float)
        assert len(y)==3*sr
        y[:120]*=np.linspace(0,1,120)
        y[-120:]*=np.linspace(1,0,120)
        sounds[k]=y/np.sqrt(np.mean(y*y))
    scale=min(2100,30000/max(abs(y).max() for y in sounds.values()))
    order=list(names)
    rng.shuffle(order)
    trials.append(dict(name='Talk',start=t,order=order,
                       wav={k:clip(y*scale) for k,y in sounds.items()}))
page=Path(__file__).with_name('listen.html').read_text()
page=page.replace(page.split('const labels=')[1].split(';')[0],json.dumps(names))
page=page.replace('L2 · TALK 01','KICK 01').replace('動きの要点をどこまで減らせる？','蹴った履歴だけで、声は戻る？')
(root/'listen.html').write_text(page.replace('trajectory-votes','kick-votes').replace('__DATA__',json.dumps(trials)))
