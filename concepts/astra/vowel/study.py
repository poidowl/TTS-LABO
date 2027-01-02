"""Exchange one component at a time with a synthetic /a/ in a 100 ms voiced core."""
import json
import struct
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read

from select_a import find

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from experiment import spec

MODES = ['base','pitch','air','phase','shape','half','open']


def frames(path, version):
    raw = path.read_bytes()
    magic, v, rate, n, hop = struct.unpack_from('<4sHIIH', raw)
    if (magic,v,rate,hop) != (b'KOE1',version,24000,240) or len(raw)!=16+52*((n+239)//240):
        raise ValueError('Expected 24 kHz KOE1 with matching frame count')
    return np.frombuffer(raw,'u1',offset=16).reshape(-1,52)


def pack(m):
    return struct.pack('<4sHIIH',b'KOE1',2,24000,len(m)*240,240)+m.tobytes()


def hz(m):
    return m[:,:2].copy().view('<u2').ravel()/32


def power(m):
    return 10*np.log10((10**((m[:,4:32]*.5-95)/10)).sum(1,keepdims=True))


def swap(ref, donor, mode):
    out=ref.copy()
    if mode=='base':
        return out
    # Swap only the central 10 frames. Four outside frames on either side
    # carry the surrounding recording. Do not splice rendered waveforms.
    m=out[4:14]
    if mode=='pitch':
        ratio=hz(donor)/np.median(hz(donor))
        m[:,:2]=np.rint(ratio*np.median(hz(m))*32).astype('<u2').view('u1').reshape(-1,2)
    elif mode=='phase':
        m[:,32:40]=donor[:,32:40]
    elif mode in ('shape','open','half','air'):
        field=slice(40,52) if mode=='air' else slice(4,32)
        val=donor[:,field]+2*(power(m)-power(donor))
        m[:,field]=np.clip(np.rint(val),0,255)
    else:
        raise ValueError(mode)
    return out


def analyze(src,koe,tag,dest,donors,offset):
    selected=find(src,koe)
    original=frames(koe,1)
    sr,x=read(src)
    if len(x)!=struct.unpack_from('<I',koe.read_bytes(),10)[0]:
        raise ValueError("WAV length mismatch")
    folder=dest/tag
    folder.mkdir()
    for _,i,*_ in selected:
        if i<4 or i+14>len(original):
            raise ValueError('Candidate needs 40 ms margins')
        ref=original[i-4:i+14].copy()
        a=ref[:,40:]
        a[:]=np.where(a,np.clip(np.rint(a+offset*2),1,255),0)
        for mode in MODES:
            donor=donors[{'half':1,'open':2}.get(mode,0)]
            out=swap(ref,donor,mode)
            (folder/f'{i}-{mode}.koe').write_bytes(pack(out))
    subprocess.run(['node',HERE.parent/'flight/render.mjs','render',folder],check=True)
    rows=[]
    for _,i,f1,f2,pitch in selected:
        orig=x[(i-4)*240:(i+14)*240].astype(float)/32768
        anchor=spec(orig)[4:14]
        mask=anchor>-80
        def distance(signal):
            err=spec(signal)[4:14]-anchor
            center=(err*mask).sum(1)/mask.sum(1).clip(1)
            return float(np.abs((err-center[:,None])[mask]).mean())
        scores={}
        for mode in MODES:
            y=read(folder/f'{i}-{mode}.wav')[1].astype(float)/32768
            scores[mode]=distance(y)
        rows.append(dict(frame=i,f1=f1,f2=f2,f0=pitch,errors=scores))
    if not rows:
        raise ValueError('No matching candidates')
    print(tag,len(rows))
    for m in MODES:
        a=np.array([r['errors'][m] for r in rows])
        b=np.array([r['errors']['shape'] for r in rows])
        print(m,round(a.mean(),3),round(np.median(a),3),int(sum(a<b)))
    return rows


def run(angel,aka,talk,tka,dest):
    dest.mkdir(exist_ok=False,parents=True)
    subprocess.run(['node',HERE/'render.mjs',dest],check=True)
    offset=np.array(json.loads((dest/'inputs.json').read_text())['offset'])
    donors=[]
    for j in range(3):
        m=frames(dest/f'a{j}.koe',2)
        v=m[hz(m)>0]
        center=len(v)//2
        donors.append(v[center-5:center+5])
    report={tag:analyze(src,p,tag,dest,donors,offset) for src,p,tag in
            [(talk,tka,'Talk'),(angel,aka,'Angel')]}
    (dest/'scores.json').write_text(json.dumps(report,indent=2))


if __name__=='__main__':
    run(*map(Path,sys.argv[1:]))
