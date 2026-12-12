import sys,json,subprocess
from pathlib import Path
import numpy as np
from bridge import parse,pack,select,frames,pitch,runs
from speed import timed,calibrate
from motion import make,MODES

here=Path(__file__).resolve().parent


def align(raw,blob):
    trace=[]
    for x,y in zip(runs(frames(raw)),parse(blob),strict=True):
        if not pitch(x)[0]:
            # KWP unvoiced frames come from the original-clock roundtrip.
            assert len(x)==len(y)
            t=list(range(len(x)))
        else:
            t=[0]
            for row in y[1:-1]:
                t.append(t[-1]+1+int(np.flatnonzero((x[t[-1]+1:]==row).all(1))[0]))
            t.append(len(x)-1)
            assert np.array_equal(x[t],y)
        trace.append(t)
    return trace


def run(base,bridge,compare,out):
    out.mkdir()
    raw=base.read_bytes()
    cap=calibrate(raw)
    blob=(bridge/'pool9.kwp').read_bytes()
    trace=align(raw,blob)
    # Keep the true L1 unvoiced runs even if KWP rounds them differently.
    blob=pack(y if pitch(y)[0] else x for x,y in zip(runs(frames(raw)),parse(blob)))
    for name in ['talk']+list(map(str,range(9))):
        if name=='talk':
            ref=raw
            limits=None
        else:
            ref=(compare/(name+'.koe')).read_bytes()
            blob=pack(select(x,9) if pitch(x)[0] else x for x in runs(frames(ref)))
            raw,trace=timed(blob,.18,cap,len(frames(ref)))
            assert raw==(compare/(name+'_budget.koe')).read_bytes()
            limits=cap
        (out/(name+'_ref.koe')).write_bytes(ref)
        for mode in MODES:
            data=make(blob,raw,trace,mode,limits)
            if name!='talk' and mode=='linear':
                assert data==raw
            (out/(name+'_'+mode+'.koe')).write_bytes(data)
    subprocess.run(['node',here.parent/'flight/render.mjs','render',out],check=True)


if __name__=='__main__':
    run(*map(Path,sys.argv[1:]))
