from pathlib import Path
import json,sys,subprocess,lzma
import numpy as np
from kick import encode,decode,unpack,frames,pitch
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from analysis import encode as analyse

variants={'exact':(1,1,0),'fine':(2,4,0),'mid':(4,8,0),'coarse':(6,12,0),
          'light':(8,16,0),'coast':(4,8,1),'phase':(4,1,0),'wall':(4,8,-1),'wide':(6,12,-1),'tight':(3,6,-1),'far':(4,8,-2)}


def run(src,out):
    out.mkdir()
    v1=analyse(src)
    js="""import {AIR_HZ_GRID,expectedFftBinsPerAirBand} from '../gesture/renderer.mjs'
console.log(JSON.stringify(Array.from(AIR_HZ_GRID,h=>10*Math.log10(expectedFftBinsPerAirBand(h,24000,512)))))"""
    offset=np.array(json.loads(subprocess.check_output(['node','--input-type=module','-e',js],cwd=HERE)))
    m=np.frombuffer(v1,'u1',offset=16).reshape(-1,52).copy()
    a=m[:,40:]
    a[:]=np.where(a,np.clip(np.rint(a+offset*2),1,255),0)
    raw=v1[:4]+b'\x02'+v1[5:16]+m.tobytes()
    (out/'base.koe').write_bytes(raw)
    stats=dict(raw=len(raw),xz=len(lzma.compress(raw,preset=3)),variants={})
    for tag,args in variants.items():
        file=out/(tag+'.kik')
        file.write_bytes(encode(raw,*args))
        data=file.read_bytes()
        y=decode(data)
        assert len(raw)==len(y) and np.array_equal(pitch(frames(raw)),pitch(frames(y)))
        if tag=='exact':
            assert y==raw
        (out/(tag+'.koe')).write_bytes(y)
        z=unpack(data)[0][2:]
        vel=np.cumsum(unpack(data)[0][1:],axis=0)
        old,new=vel[:-1],vel[1:]
        events=dict(reverse=int((old*new<0).sum()),launch=int(((old==0)&(new!=0)).sum()),
                    stop=int(((old!=0)&(new==0)).sum()),adjust=int(((old*new>0)&(z!=0)).sum()))
        assert sum(events.values())==np.count_nonzero(z)
        controls=[]
        for order in [0,1]:
            c=encode(raw,*args,order=order)
            assert decode(c)==y
            controls.append(len(c))
        r=dict(events=events,size=len(data),position=controls[0],velocity=controls[1],
               packed_states=16+len(lzma.compress(frames(y).T.tobytes(),preset=3)),
               kicks=int(np.count_nonzero(z)),slots=z.size,active=int(np.any(z,axis=1).sum()))
        stats['variants'][tag]=r
        print(tag,r)
    (out/'sizes.json').write_text(json.dumps(stats,indent=2))
    subprocess.run(['node',HERE.parent/'flight/render.mjs','render',out],check=True)


if __name__=='__main__':
    run(*map(Path,sys.argv[1:]))
