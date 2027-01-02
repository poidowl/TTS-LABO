"""High-F1 /a/-like candidates, not phonetic labels."""
import numpy as np
from scipy.io.wavfile import read
from scipy.signal import resample_poly
from scipy.linalg import solve_toeplitz


def formants(x):
    y = np.diff(x, prepend=0) + .03*np.r_[0, x[:-1]]
    y *= np.hamming(len(x))
    r = np.correlate(y,y,'full')[len(x)-1:len(x)+12]
    r[0] += 1e-8
    roots = np.roots(np.r_[1, solve_toeplitz(r[:-1],-r[1:])])
    f = np.angle(roots)*12000/(2*np.pi)
    bw = -np.log(abs(roots).clip(1e-9))*12000/np.pi
    v = np.sort(f[(f>350)&(bw<550)])
    return v[:2] if len(v)>1 else [0,0]


def find(src, koe, count=12):
    sr,x = read(src)
    m = np.fromfile(koe,'u1',offset=16).reshape(-1,52)
    assert sr==24000 and len(m)==(len(x)+239)//240
    x = resample_poly(x.astype(float)/32768,1,2)
    f = m[:,:2].copy().view('<u2').ravel()/32
    level = m[:,4:32].max(1)*.5-95
    good = (f>=185)&(f<=395)&(level>level.max()-28)
    fmt = np.zeros((len(m),2))
    for i in np.flatnonzero(good):
        c = i*120+60
        if c>=180 and c+180<=len(x):
            fmt[i]=formants(x[c-180:c+180])
    hit = good & (fmt[:,0]>=670)&(fmt[:,0]<=1100)&(fmt[:,1]>=1150)&(fmt[:,1]<=1920)
    scores=[]
    for i in range(1,len(m)-11):
        p = slice(i,i+10)
        if not good[p].all() or hit[p].sum()<7: continue
        if max(f[p])/min(f[p])>1.28: continue
        a,b=np.median(fmt[p],axis=0)
        cost=(10-hit[p].sum())+abs(a-850)/200+abs(b-1450)/400
        scores.append((float(cost),i,int(a),int(b),round(float(np.median(f[p])))))
    chosen=[]
    for s in sorted(scores):
        if all(abs(s[1]-t[1])>=70 for t in chosen):
            chosen.append(s)
            if len(chosen)==count: break
    return sorted(chosen,key=lambda s:s[1])
