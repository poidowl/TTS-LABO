from pathlib import Path
import json,sys
import numpy as np
from speed import calibrate,compile_speed,steps,frames,runs,pitch,travel
from bridge import compile_ir


def report(raw,limits,ref,cut):
    src=runs(frames(ref))
    dst=runs(frames(raw))
    assert len(src)==len(dst)
    starts=np.cumsum([0]+list(map(len,src[:-1])))
    pairs=[(x,y) for i,x,y in zip(starts,src,dst) if i>=cut and pitch(x)[0]]
    bad=np.concatenate([travel(y) for x,y in pairs])>limits
    err=np.array([10*abs(len(x)-len(y)) for x,y in pairs])
    return dict(seconds=len(frames(raw))/100,runs=len(pairs),steps=len(bad),
                flags=int(bad.any(1).sum()),channels=bad.sum(0).tolist(),duration_mae=float(err.mean()))


def run(base,src,out):
    out.mkdir()
    ref=base.read_bytes()
    limits=calibrate(ref)
    print('limits',limits)
    results={'limits':limits.tolist()}
    for name,folder,tag,scale,target,cut in [
        ('talk',src,'pool9',json.loads((src/'pool9.json').read_text())['scale'],ref,2119),
        ('kana',src/'kana','compiled',.18,(src/'kana/legacy.koe').read_bytes(),0)]:
        d=results[name]={'source':report(target,limits,target,cut)}
        print(name,d)
        blob=(folder/(tag+'.kwp')).read_bytes()
        original=(folder/(tag+'.koe')).read_bytes()
        assert compile_ir(blob,scale)[0]==original
        for mode in ['before','extend','reuse']:
            raw=original if mode=='before' else compile_speed(blob,scale,limits,mode)[0]
            (out/(name+'_'+mode+'.koe')).write_bytes(raw)
            d[mode]=report(raw,limits,target,cut)
            print(mode,d[mode])
    (out/'results.json').write_text(json.dumps(results,indent=2))


if __name__=='__main__':
    run(*map(Path,sys.argv[1:]))
