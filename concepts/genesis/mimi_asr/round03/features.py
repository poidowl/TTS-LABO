"""Inspect acoustic cues using existing MIMI spectra plus a fixed filterbank."""
from pathlib import Path
import numpy as np
from scipy.fft import dct
from scipy.signal import resample_poly
from mimi_phones import recognition as r,dsp
from mimi_phones.bank import load_manifest, _phone_boundaries
import json, sys

def features(path):
    f=r.measure(path)
    wave=dsp.read_wav_pcm16(path)
    x=resample_poly(wave['samples'],16000,wave['sr'])
    window=dsp._frame_windows(x,len(f['db']),400)*dsp.HANN_25MS
    power=np.abs(np.fft.rfft(window,n=512,axis=1))**2
    # 32 overlapping filters on a mel scale, compressed before the DCT.
    axis=np.linspace(0,8000,power.shape[1])
    centers=700*np.expm1(np.linspace(np.log1p(50/700),np.log1p(7650/700),34))
    a,b,c=[centers[i:i+32,None] for i in range(3)]
    bank=np.maximum(0,np.minimum((axis-a)/(b-a),(c-axis)/(c-b)))
    mel=power@bank.T
    mel=mel/np.maximum(mel.mean(),1e-12)
    return dict(shape=f['shape'],db=f['db'],level=f['rel_db'],period=f['periodicity'],
                mel=mel,flux=f['onset'][:,:6],signature=f['wav_sha256'],hop=f['hop_samples'],
                total=f['total_wav_samples'])

def cache(paths,out):
    out=Path(out)
    out.mkdir(parents=True,exist_ok=True)
    for i,path in enumerate(paths):
        dest=out/(str(i)+'.npz')
        if not dest.exists():
            np.savez(dest,**features(path))
    print(out,len(paths),flush=True)

def load(path):
    with np.load(path,allow_pickle=False) as d:return {k:d[k] for k in d.files}

def spans(rec,f):
    info=dict(hop_samples=int(f['hop']),n_frames=len(f['db']),total_wav_samples=int(f['total']))
    b=_phone_boundaries(rec,info,set())
    return [(p['symbol'],b[p['start_sample']],b[p['end_sample']]) for p in rec['phones'] if b[p['end_sample']]>b[p['start_sample']]]

if __name__=='__main__':
    for part in sys.argv[1:]:
        if Path(part).is_file():
            files=[x['resolved_wav_path'] for x in load_manifest(part)]
        else:
            files=sorted(Path(part,'wavs').glob('*.wav'))
            assert files,part
        cache(files,Path('feat',part))
