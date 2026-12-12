"""Offline shuffled comparison. Generated clocks are aligned by run boundary."""
from pathlib import Path
import sys,random,json
import numpy as np
from scipy.io.wavfile import read
from listen import clip
from motion import frames,runs

out=Path(sys.argv[1])
labels=dict(ref='基準と同じ',linear='直線',stop='各点で静止',past='次の区間を見ない',
            ahead='一区間先読み',jerk='区間全体で躍度を抑制')
trials=[]
rng=random.Random(298)
for name,root,start,end in [('録音の時計',out,222,246),('録音の時計',out,246,264),
                            ('生成の時計',out/'clock',222,246),('生成の時計',out/'clock',246,264),
                            ('かな・例',out,0,None),('かな・文心局',out,4,None)]:
    sounds={}
    for mode in labels:
        path=root/(('talk' if end else str(start))+'_'+mode)
        sr,y=read(path.with_suffix('.wav'))
        assert sr==24000
        if end:
            b=np.cumsum([0]+list(map(len,runs(frames(path.with_suffix('.koe').read_bytes())))))
            y=y[240*b[start]:240*b[end]]
            if mode=='ref':
                position=b[start]/100
        y=y.astype(float)
        y[:120]*=np.linspace(0,1,120)
        y[-120:]*=np.linspace(1,0,120)
        sounds[mode]=y/np.sqrt(np.mean(y*y))
    gain=min(2100,30000/max(abs(y).max() for y in sounds.values()))
    order=list(labels)
    rng.shuffle(order)
    trials.append(dict(name=name,start=position if end else None,order=order,
                       wav={k:clip(y*gain) for k,y in sounds.items()}))
page=Path(__file__).with_name('listen.html').read_text()
page=page.replace(page.split('const labels=')[1].split(';')[0],json.dumps(labels))
page=page.replace('L2 · TALK 01','MOTION 01').replace('動きの要点をどこまで減らせる？','先を読むと、声はどう変わる？')
page=page.replace('録音を初代 .koe に変換して再生した音','初代互換の再生音（かなは元の合成音）').replace('音量は','生成の時計では基準音だけ尺が異なります。音量は')
page=page.replace("t.name+' '+t.start+'秒'","t.name+(t.start?' '+t.start+'秒':'')")
page=page.replace("play('base',","play('ref',").replace('trajectory-votes','motion-votes')
(out/'listen.html').write_text(page.replace('__DATA__',json.dumps(trials)))
