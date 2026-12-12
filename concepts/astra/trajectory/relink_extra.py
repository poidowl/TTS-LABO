"""Separate perturbation probe. Asymmetric triangular timing offset, fixed estimator."""
from pathlib import Path
import sys,subprocess
import numpy as np
from link_trial import spans,frames,LOW,HIGH,HERE
from relink import repair
from link_score import metrics,wav


def run(root,out):
    out.mkdir()
    raw=(root/'base.koe').read_bytes()
    x=frames(raw)
    y=x.copy()
    regions=list(spans(x))
    for i,(a,b) in enumerate(regions):
        t=np.arange(b-a)
        u=t/t[-1]
        shift=2.4*np.minimum(u/.4,(1-u)/.6)*(-1 if i%2 else 1)
        for cols,d in [(LOW,shift),(HIGH,-shift)]:
            for j in cols:
                y[a:b,j]=np.rint(np.interp(t+d,t,x[a:b,j]))
    warped=raw[:16]+y.tobytes()
    fixed,log=repair(warped)
    print('changed',sum(bool(d) for _,_,d,_ in log))
    for name,data in [('before',warped),('after',fixed)]:
        (out/(name+'.koe')).write_bytes(data)
    subprocess.run(['node',HERE.parent/'flight/render.mjs','render',out],check=True)
    for name in ('before','after'):
        z=metrics(wav(out/(name+'.wav')),wav(root/'base.wav'),regions)
        print(name,z[:,2].mean(),z[:,4].sum())


if __name__=='__main__':
    run(*map(Path,sys.argv[1:]))
