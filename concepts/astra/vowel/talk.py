"""Talk-only Vowel 02. Rerun the 12 selected windows, preserving chronological groups."""
import hashlib
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read

from study import HERE, frames, hz, pack, swap, spec
from analysis import encode

FIRST=(36,170,551,626,696,1225)
LAST=(2759,3256,3388,3761,4104,4180)
MODES={'original':(0,0),'previous':(50,0),'talk':(75,14)}



def distance(anchor,y):
    mask=anchor>-80
    err=spec(y)[4:14]-anchor
    centered=err-((err*mask).sum(1)/mask.sum(1).clip(1))[:,None]
    return float(abs(centered[mask]).mean())


def run(src,root):
    sr,x=read(src)
    if hashlib.sha256(src.read_bytes()).hexdigest()!='5948ff07418858c757244e80c5f9f6fffdcb7383533b3e7130705aceac920c86':
        raise ValueError('Requires the original sample_all_talk.wav')
    x=x/32768.
    root.mkdir(exist_ok=False,parents=True)
    subprocess.run(['node',HERE/'talk_donors.mjs',root],check=True)
    offset=np.array(json.loads((root/'offset.json').read_text()))
    (root/'source.koe').write_bytes(encode(src))
    m=frames(root/'source.koe',1).copy()
    a=m[:,40:]
    a[:]=np.where(a,np.clip(np.rint(a+offset*2),1,255),0)
    donors={}
    for p in root.glob('a-*.koe'):
        v=frames(p,2)
        v=v[hz(v)>0]
        j=len(v)//2
        donors[tuple(map(int,p.stem.split('-')[1:]))]=v[j-5:j+5]
    air={}
    for p in root.glob('b-*.koe'):
        v=frames(p,2)
        v=v[hz(v)>0]
        j=len(v)//2
        air[int(p.stem.split('-')[1])]=v[j-5:j+5]
    soft=frames(root/'soft.koe',2)
    soft=soft[hz(soft)>0]
    soft=soft[len(soft)//2-5:len(soft)//2+5]
    windows=root/'windows'
    windows.mkdir()
    for i in FIRST+LAST:
        ref=m[i-4:i+14]
        assert np.all(hz(ref[4:14])>0)
        edits={'control':ref}
        for key,d in donors.items():
            if i in FIRST or key in MODES.values():
                label=next((name for name,opt in MODES.items() if key==opt),f'{key[0]}-{key[1]}')
                edits[label]=swap(ref,d,'shape')
        edits['air']=swap(ref,donors[0,0],'air')
        edits['plusair']=edits['talk'].copy()
        edits['plusair'][:,40:]=edits['air'][:,40:]
        for name in ['original','previous']:
            edits[name+'Both']=edits[name].copy()
            edits[name+'Both'][:,40:]=edits['air'][:,40:]
        for db,donor in air.items():
            if db!=15 and i in LAST:
                continue
            y=swap(ref,donor,'shape')
            y[:,40:]=swap(ref,donor,'air')[:,40:]
            edits['shelf'+str(db)]=y
        edits['soft']=swap(ref,soft,'shape')
        edits['soft'][:,40:]=swap(ref,soft,'air')[:,40:]
        for tag,y in edits.items():
            assert np.array_equal(y[:,:4],ref[:,:4])
            assert np.array_equal(y[:,32:40],ref[:,32:40])
            assert np.array_equal(y[:4],ref[:4]) and np.array_equal(y[14:],ref[14:])
            if not tag.startswith('shelf') and not tag.endswith('Both') and tag not in ('air','plusair','soft'):
                assert np.array_equal(y[:,40:],ref[:,40:])
            (windows/f'{i}_{tag}.koe').write_bytes(pack(y))
    subprocess.run(['node',HERE.parent/'flight/render.mjs','render',windows],check=True)
    result={}
    for name,indices in [('first',FIRST),('last',LAST)]:
        rows={}
        for i in indices:
            anchor=spec(x[(i-4)*240:(i+14)*240])[4:14]
            rows[i]={p.stem.split('_')[1]:distance(anchor,read(p)[1]/32768.)
                     for p in sorted(windows.glob(f'{i}_*.wav'))}
        means={t:float(np.mean([r[t] for r in rows.values()])) for t in rows[indices[0]]}
        result[name]=dict(rows=rows,means=means)
        print(name,{t:round(v,3) for t,v in sorted(means.items(),key=lambda x:x[1])})
        for i,r in rows.items():
            print(i,*(round(r[t],2) for t in ('originalBoth','previousBoth','plusair','shelf15')))
    (root/'report.json').write_text(json.dumps(result,indent=2))


if __name__=='__main__':
    run(*map(Path,sys.argv[1:]))
