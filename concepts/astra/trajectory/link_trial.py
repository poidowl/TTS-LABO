"""Link 01: balanced timing intervention on 24 kHz KOE1 v2."""
import sys,subprocess
from pathlib import Path
import numpy as np
from path2 import frames,pitch,runs

HERE=Path(__file__).resolve().parent
LOW=np.r_[4:22,40:48]
HIGH=np.r_[22:32,48:52]
CELLS={'A':(False,False),'B':(True,False),'C':(False,True),'D':(True,True)}


def spans(x):
    p=0
    for v in runs(x):
        if len(v)>=16 and pitch(v)[0]:
            yield p,p+len(v)
        p+=len(v)


def alter(raw,delay,coarse,split,sign):
    x=frames(raw)
    y=x.copy()
    for a,b in spans(x):
        t=np.arange(b-a)
        ramp=np.sin(np.pi*t/(b-a-1))**2
        ramp[[0,-1]]=0
        for cols,way in [(LOW,sign),(HIGH,-sign if split else sign)]:
            u=t+way*delay*ramp
            assert np.all(np.diff(u)>0)
            z=np.stack([np.interp(u,t,x[a:b,j]) for j in cols],axis=1)
            if coarse:
                z+=ramp[:,None]*(12*np.rint(z/12)-z)
            y[a:b,cols]=np.clip(np.rint(z),0,255)
    return raw[:16]+y.tobytes()


def generate(src,out):
    raw=src.read_bytes()
    out.mkdir()
    (out/'base.koe').write_bytes(raw)
    for d in (3,1):
        for tag,(coarse,split) in CELLS.items():
            for suffix,sign in [('p',1),('m',-1)]:
                (out/f'{d}{tag}{suffix}.koe').write_bytes(alter(raw,d,coarse,split,sign))
    subprocess.run(['node',HERE.parent/'flight/render.mjs','render',out],check=True)


if __name__=='__main__':
    generate(*map(Path,sys.argv[1:]))
