"""Front end experiments for MIMI. Call with the ASR branch's mimi directory on PYTHONPATH."""
import numpy as np
from scipy.fft import dct
from scipy.signal import resample_poly
from mimi_phones import recognition as r, dsp
from pathlib import Path
from functools import lru_cache
from dataclasses import replace
from mimi_phones.bank import load_manifest

@lru_cache(maxsize=4)
def filters(bands):
    hz=np.linspace(0,8000,257)
    pts=700*np.expm1(np.linspace(np.log1p(50/700),np.log1p(7650/700),bands+2))
    a,b,c=[pts[i:i+bands,None] for i in range(3)]
    return np.maximum(0,np.minimum((hz-a)/(b-a),(c-hz)/(c-b)))

def measure(path, base=r.measure):
    f=base(path)
    w=dsp.read_wav_pcm16(path)
    x=resample_poly(w['samples'],16000,w['sr'])
    windows=dsp._frame_windows(x,len(f['db']),400)*dsp.HANN_25MS
    power=np.abs(np.fft.rfft(windows,n=512,axis=1))**2
    f['mel']=10*np.log10(np.maximum(power@filters(26).T,1e-12))
    f['raw']=10*np.log10(np.maximum(power@dsp.ERB_FB.T,1e-12))
    return f

def features(f,kind='shape',n=15,norm=False):
    x=dct(f[kind],norm='ortho',axis=1)[:,1:n+1]
    x=np.column_stack([x,f['rel_db'],f['periodicity']])
    act=f['rel_db']>-26
    if act.any():
        x-=x[act].mean(axis=0)
        if norm:
            x/=np.maximum(1e-4,x[act].std(axis=0))
    d=dsp._regression_delta(x)
    return np.column_stack([x,d,dsp._regression_delta(d)])

def fit(records,extract,source=measure):
    old=r.observations,r.measure
    try:
        r.observations=extract
        r.measure=source
        return r.train(records)
    finally:
        r.observations,r.measure=old

def pause(model):
    t=model.transitions.copy()
    i=model.labels.index('_')
    t[i,i]=0
    return replace(model,transitions=t)

def tokens(model,cost):
    return [s['symbol'] for s in r.decode(model,cost)['segments'] if s['symbol']!='_']
