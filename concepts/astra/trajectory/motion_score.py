import sys,json
from pathlib import Path
import numpy as np
from motion import MODES,frames,pitch,runs
from arc import distance
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from experiment import spec
from mimi import wav,verify


def inspect(root,name,modes=MODES):
    out={}
    for mode in ('ref',*modes):
        path=root/(name+'_'+mode)
        x=frames(path.with_suffix('.koe').read_bytes())
        parts=runs(x)
        b=np.cumsum([0]+list(map(len,parts)))
        y=wav(path.with_suffix('.wav'))
        bands=spec(y)
        if mode=='ref':
            ids=[i for i,v in enumerate(parts) if pitch(v)[0] and (name not in ('talk','clock') or b[i]>=2119)]
            reference=y
        samples=[]
        acc=[]
        jerk=[]
        vectorjerk=[]
        for i in ids:
            v=parts[i]
            speed=distance(v)
            acc.extend(np.diff(speed))
            jerk.extend(np.diff(speed,n=2))
            z=np.column_stack((48*np.log2(pitch(v)),v[:,np.r_[4:32,40:52]]*.5/np.sqrt(40)))
            vectorjerk.extend(np.linalg.norm(np.diff(z,n=3,axis=0),axis=1))
            h=bands[b[i]:b[i+1]]
            samples.append(np.column_stack([np.interp(np.linspace(0,len(h)-1,33),np.arange(len(h)),c) for c in h.T]))
        a=np.array(samples)
        if mode=='ref':
            anchor=a
        error=abs(a-anchor)
        def rms(v):
            return float(np.mean(np.square(v))**.5)
        row=dict(acc=rms(acc),jerk=rms(jerk),vector_jerk=rms(vectorjerk),
                 mae=float(error[anchor>-65].mean()))
        if name=='talk' and len(y)==len(reference):
            row['flags']=sum(e['peak_ms']>=21190 for e in verify(y,reference)['rules']['REF']['events'])
        out[mode]=row
    return out


if __name__=='__main__':
    root=Path(sys.argv[1])
    results={k:inspect(root,k) for k in ['talk']+list(map(str,range(9)))}
    (root/'scores.json').write_text(json.dumps(results,indent=2))
    for names in [['talk'],list(map(str,range(1,9)))]:
        for m in results[names[0]]:
            print(m,*np.round(np.mean([list(results[i][m].values()) for i in names],axis=0),4))
