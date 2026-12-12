from pathlib import Path
import ast
import numpy as np
from scipy.io.wavfile import read, write

tags = ['full','core','vowels','solo','balanced']
def load(tag, i):
    sr, x = read(f'{tag}-ぬくみ-{i}.wav')
    assert sr == 24000 and x.dtype == np.int16 and np.max(np.abs(x.astype(float))) < 32767
    return x.astype(float)/32768.

def bands(x):
    # Median short-term shape across the corpus, excluding baseline silence
    y = x[:len(x)//480*480].reshape(-1,480)
    p = abs(np.fft.rfft(y*np.hanning(480)))**2
    return np.array([p[:,a:b].sum(axis=1) for a,b in [(1,10),(10,20),(20,40),(40,80),(80,160),(160,241)]]).T

def db(x):
    return 10*np.log10(x+1e-14)

for name in tags:
    assert Path(name+".log").read_bytes() == Path("full.log").read_bytes()
    assert len(Path(name+".log").read_text().splitlines()) == 60
    for idx in range(60):
        assert load(name,idx).shape == load("full",idx).shape
ref = Path('full.log').read_text().splitlines()[:50]
assert len(ref) == 50
for tag in tags:
    assert Path(tag+'.log').read_text().splitlines()[:50] == ref
    m = [list(map(int,l.split()[1:])) for l in Path(tag+'.mask').read_text().splitlines() if l.startswith('mask ')][:50]
    assert len(m)==50
    diff, rms, ratios = [], [], {}
    for i,l in enumerate(ref):
        a,b = load('full',i),load(tag,i)
        assert a.shape == b.shape
        rms.append(db(np.mean(b*b)))
        keep = np.mean(a[:len(a)//480*480].reshape(-1,480)**2,axis=1)>1e-5
        diff.extend(abs(db(bands(b)[keep])-db(bands(a)[keep])))
        for c,t,u,e in ast.literal_eval(l.split(' ',1)[1]):
            if u-t<.03: continue
            k=slice(round(24000*t),round(24000*u))
            ratios.setdefault(c.split('-')[0],[]).append(db(np.mean(b[k]**2))-db(np.mean(a[k]**2)))
    print(tag, 'omitted/total',np.sum(m,axis=0),'median RMS',round(np.median(rms),2),
          'median absolute band error',np.round(np.median(diff,axis=0),2))
    print(sorted((round(float(np.median(v)),1),c,len(v)) for c,v in ratios.items() if len(v)>=5))
for tag in tags:
    seq = []
    for i in [3,19,43]:
        seq.extend([load(tag,i)[7200:],np.zeros(4800)])
    write(tag+'.wav',24000,np.rint(np.concatenate(seq)*32768).astype('i2'))
seq = [np.r_[load(tag,3)[7200:], np.zeros(6000)] for tag in tags]
write('ladder.wav',24000,np.rint(np.concatenate(seq)*32768).astype('i2'))

extra = Path('full.log').read_text().splitlines()[50:]
assert len(extra) == 10
for tag in ['solo','balanced']:
    assert Path(tag+'.log').read_text().splitlines()[50:] == extra
    errors = {'F':[], 'P':[], 'H':[]}
    for i,l in enumerate(extra,50):
        x,y = load('full',i),load(tag,i)
        assert x.shape == y.shape
        for c,t,u,e in ast.literal_eval(l.split(' ',1)[1]):
            key = c.split('-')[0]
            if key not in errors or u-t<.03: continue
            k = slice(round(t*24000),round(u*24000))
            errors[key].append(db(np.mean(y[k]**2))-db(np.mean(x[k]**2)))
    for c,v in errors.items():
        print(tag,c,len(v),'median signed and absolute dB', np.round([np.median(v),np.median(np.abs(v))],2))
clips = [np.r_[load(tag,i)[7200:],np.zeros(4800)] for i in [51,57] for tag in ['full','solo','balanced']]
write('holdout.wav',24000,np.rint(np.concatenate(clips)*32768).astype('i2'))
