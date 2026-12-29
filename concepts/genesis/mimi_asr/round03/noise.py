"""Paired synthetic noise probe. One fixed band-limited Gaussian realization per clip."""
from pathlib import Path
from scipy.io.wavfile import read,write
from scipy.signal import butter,sosfilt
import numpy as np

def probe(parent='j3',out='noise'):
    here=Path(out)/'wavs'
    here.mkdir(exist_ok=True,parents=True)
    for i,p in enumerate(sorted(Path(parent,'wavs').glob('*.wav'))):
        sr,x=read(p)
        assert x.dtype==np.int16 and x.ndim==1
        x=x.astype(float)
        n=np.random.default_rng(24112+i).standard_normal(len(x))
        n=sosfilt(butter(4,[100,7500],fs=sr,btype='bandpass',output='sos'),n)
        n*=np.linalg.norm(x)/np.linalg.norm(n)/np.sqrt(10)
        y=x+n
        scale=min(1.,32766/np.abs(y).max())
        z=np.rint(y*scale).astype(np.int16)
        assert abs(20*np.log10(np.linalg.norm(x)/np.linalg.norm(z/scale-x))-10)<.01
        write(here/p.name,sr,z)

if __name__=='__main__':probe()
