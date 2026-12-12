"""Offline WTW comparison, 24 kHz PCM. Never publish private/."""
import json, os, sys, platform, subprocess, re, hashlib
from pathlib import Path
import numpy as np
from scipy import signal,ndimage
import scipy
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'astra'))
import mimi
sr=24000
names=['ref','World','Astra','Carbon','AC','CA']
def db(a):
    return 10*np.log10(np.maximum(a,1.e-12))
def loud(x):
    p=subprocess.run(['ffmpeg','-hide_banner','-nostats','-threads','1','-f','f64le','-ar','24000','-ac','1','-i','pipe:0','-af','loudnorm=print_format=json','-f','null','-'],input=x.astype('<f8').tobytes(),stderr=subprocess.PIPE,check=True)
    s=p.stderr.decode()
    vals=json.loads(s[s.rfind('{'):s.rfind('}')+1])
    return float(vals['input_i']),float(vals['input_tp'])
def level(xs):
    l=np.array([loud(x) for x in xs])
    assert np.isfinite(l).all()
    target=min(-23.,np.min(l[:,0]-l[:,1])-2.)
    ys=[x*10**((target-v)/20.) for x,(v,tp) in zip(xs,l)]
    assert max(abs(x).max() for x in ys)<.95
    return ys
def windows(x):
    # Maximum RMS of changes in log HF power in a 3 second window.
    h=np.maximum(-60,mimi.high(x))
    s=np.convolve(np.diff(h)**2,np.ones(599),'valid')
    t=np.arange(len(s))
    for a in [2800,6600]:
        s[(t<a+600)&(t+600>a)]=-1.
    k=int(s.argmax())
    assert s[k]>0
    return [(14*sr,17*sr),(33*sr,36*sr),(k*120,k*120+3*sr),(0,len(x))]
def pitch(x):
    # Shared normalized autocorrelation, 40 ms frames, 80..500 Hz.
    frames=np.lib.stride_tricks.sliding_window_view(np.pad(x,(360,360)),960)[::240]
    out=[]
    for i in range(0,len(frames),128):
        y=frames[i:i+128]
        y=y-y.mean(1,keepdims=True)
        ac=np.fft.irfft(abs(np.fft.rfft(y,2048))**2)[:,:302]
        c=np.pad(np.cumsum(y*y,axis=1),((0,0),(1,0)))
        lag=np.arange(302)
        corr=2*ac/(c[:,960-lag]+c[:,960:]-c[:,lag]+1.e-15)
        peaks=(corr[:,1:-1]>=corr[:,:-2])&(corr[:,1:-1]>corr[:,2:])
        score=np.where(peaks,corr[:,1:-1]-.00045*lag[1:-1],-2)
        j=score[:,47:].argmax(1)+48
        r=np.arange(len(j))
        a,b,d=[corr[r,j+p] for p in [-1,0,1]]
        sub=np.clip(.5*(a-d)/np.minimum(a-2*b+d,-1.e-8),-.5,.5)
        out.extend(np.where((b>.55)&(score[r,j-1]>0)&(c[:,-1]>960e-6),sr/(j+sub),0.))
    return np.array(out)
def features(x):
    f=pitch(x)
    frames=np.lib.stride_tricks.sliding_window_view(np.pad(x,(120,120)),480)[::240]
    spec=abs(np.fft.rfft(frames*np.hanning(480),512))**2/(512*90)
    freq=np.fft.rfftfreq(512,1/sr)
    def bank(edges):
        return np.stack([spec[:,(freq>=a)&(freq<b)].sum(1) for a,b in zip(edges,edges[1:])],1)
    b=db(bank([150,750,1500,3000,6000,10500]))
    wide=db(bank([0,3000,12000]))
    erb=np.maximum(-80,db(bank(np.geomspace(299,11029,17)-229)))
    delta=np.diff(erb,axis=0)
    motion=np.sqrt((delta**2).mean(1))
    # Effective rank of local spectral changes (participation ratio).
    D=np.lib.stride_tricks.sliding_window_view(delta,12,axis=0)
    D=D-D.mean(2,keepdims=True)
    gram=D.swapaxes(1,2)@D
    rank=np.trace(gram,axis1=1,axis2=2)**2/((gram**2).sum((1,2))+1e-15)
    return dict(f=f,b=b,wide=wide,rank=rank,motion=motion)
def harmonics(y,fr):
    # Eight reference periods, harmonic bins and intervening half-harmonics.
    ii=np.flatnonzero((fr>0)&(ndimage.minimum_filter1d(fr,5)>0))
    assert len(ii)>0
    idx=ii[:,None]*240+120+np.arange(-512,512)[None,:]*sr/(fr[ii,None]*128)
    x=np.interp(idx,np.arange(len(y)),y,left=0,right=0)
    z=np.fft.rfft(x*np.hanning(1024))[:,:210]/256
    h=np.arange(1,25)
    phase=np.angle(z[:,h[:8]*8])
    return (db(abs(z[:,h*8])**2),db(abs(z[:,h*8+4])**2),phase-phase[:,:1]*h[:8],fr[ii,None]*h,ii)
def num(v): return round(float(v),4) if np.isfinite(v) else None
def mean(x):return num(np.mean(x)) if np.size(x) else None
def compare(x,y,a,b,hr,hy,span):
    lo,hi=span
    sel=np.arange(len(a['f']))*240+120
    ok=(sel>=lo)&(sel<hi)&(a['wide'].max(1)>-60)
    m=ok&(a['f']>0)&(b['f']>0)
    good=ok[:,None]&(a['b']>-80)
    d=b['b']-a['b']
    center=(d*good).sum(1)/np.maximum(1,good.sum(1))
    take=ok[:-1]&ok[1:]
    def link(t):
        l,h=np.diff(t['wide'],axis=0)[take].T
        return num(l@h/max(1.e-10,np.linalg.norm(l)*np.linalg.norm(h)))
    rmask=ok[6:-6]&(sel[6:-6]-1440>=lo)&(sel[6:-6]+1440<hi)
    h,g,p,hz,ii=hr
    v=ok[ii,None]&(h>-70)&(hz<=2000)
    pv=v[:,1:8] & (h[:,0:1]>-60)
    return dict(pitch_cents=mean(abs(1200*np.log2(a['f'][m]/b['f'][m]))),
        voiced_mismatch_pct=mean(100*((a['f'][ok]>0)!=(b['f'][ok]>0))),
        bands_db=[mean(abs(d[:,j][good[:,j]])) for j in range(5)],
        shape_db=mean(abs((d-center[:,None])[good])),
        harmonic_db=mean(abs(hy[0]-h)[v]), gap_db=mean(abs(hy[1]-g)[v]),
        phase_rad=mean(abs(np.angle(np.exp(1j*(hy[2]-p))))[:,1:8][pv]),
        link=link(b),motion_error=mean(abs(b['motion']-a['motion'])[take]),
        rank=mean(b['rank'][rmask]),rank_error=mean(abs(b['rank']-a['rank'])[rmask]))
def main():
    os.chdir(root/'private')
    raw=[np.fromfile(k+'.f64','<f8') for k in names]
    assert all(len(y)==len(raw[0]) and np.isfinite(y).all() for y in raw)
    spans=windows(raw[0])
    xs=level(raw)
    x=xs[0]
    a=features(x)
    hr=harmonics(x,a['f'])
    from audit import residual,analyze
    summary={}
    errors={}
    details={}
    for name,y in zip(names,xs):
        b=features(y)
        hy=harmonics(y,a['f'])
        if name in ('World','Astra','Carbon'):
            errors[name]=residual(y,x,b,a,hy,hr)
        rules=mimi.verify(y,x)['rules']
        rows=[]
        for span in spans:
            row=compare(x,y,a,b,hr,hy,span)
            for k,r in rules.items():
                row[k]=sum(span[0]<=e['peak_ms']*24<span[1] for e in r['events'])
            rows.append(row)
        summary[name]=rows
        details[name]={k:[e['peak_ms'] for e in r['events']] for k,r in rules.items()}
    bench={}
    for k in names[1:4]:
        log=json.loads(Path(k+'.json').read_text())
        t=np.array(log['ms'])
        assert t.shape==(5,2) and np.all(t>0)
        bench[k]={**log,'speed':[num(len(x)/24/v) for v in np.median(t,axis=0)],'total_x':num(len(x)/24/np.median(t.sum(1)))}
    for k in ('Carbon','Astra'):
        assert bench[k]['bytes']==16+52*((len(x)+239)//240)
    result=dict(audit=analyze(errors),seconds=len(x)/sr,windows=[[a/sr,b/sr] for a,b in spans],scores=summary,bench=bench,
        env=dict(machine=platform.machine(),cpu=next((l.split(':')[-1].strip() for l in Path('/proc/cpuinfo').read_text().splitlines() if l.startswith('model name')),'unknown'),
        python=platform.python_version(),numpy=np.__version__,scipy=scipy.__version__,node=subprocess.check_output(['node','-v'],text=True).strip(),cc=subprocess.check_output(['g++','--version'],text=True).splitlines()[0]))
    Path('summary.json').write_text(json.dumps(result,allow_nan=False,indent=2))
    Path('events.json').write_text(json.dumps(details))
if __name__=='__main__': main()
