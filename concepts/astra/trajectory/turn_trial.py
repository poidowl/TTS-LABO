"""Compare cubic tangents while holding the clock, knots and renderer fixed."""
import sys,json,subprocess
from pathlib import Path
import numpy as np
from motion_trial import align
from motion import make,frames,runs,parse,pitch
from bridge import pack,select
from speed import timed,calibrate,compile_speed
import motion_score

here=Path(__file__).resolve().parent
modes=('ahead','halt','axis')


def run(base,bridge,compare,out):
    out.mkdir()
    cap=calibrate(base.read_bytes())
    for name in ['talk','clock']+list(map(str,range(9))):
        if name in ('talk','clock'):
            ref=base.read_bytes()
            blob=(bridge/'pool9.kwp').read_bytes()
            if name=='talk':
                raw=ref
                trace=align(raw,blob)
                blob=pack(y if pitch(y)[0] else x for x,y in zip(runs(frames(raw)),parse(blob),strict=True))
            else:
                scale=json.loads((bridge/'pool9.json').read_text())['scale']
                raw,trace=compile_speed(blob,scale,cap)
        else:
            ref=(compare/(name+'.koe')).read_bytes()
            blob=pack(select(x,9) if pitch(x)[0] else x for x in runs(frames(ref)))
            raw,trace=timed(blob,.18,cap,len(frames(ref)))
        (out/(name+'_ref.koe')).write_bytes(ref)
        for mode in modes:
            data=make(blob,raw,trace,mode,None if name=='talk' else cap)
            (out/(name+'_'+mode+'.koe')).write_bytes(data)
    subprocess.run(['node',here.parent/'flight/render.mjs','render',out],check=True)
    r={k:motion_score.inspect(out,k,modes) for k in ['talk','clock']+list(map(str,range(9)))}
    (out/'scores.json').write_text(json.dumps(r,indent=2))


if __name__=='__main__':
    run(*map(Path,sys.argv[1:]))
