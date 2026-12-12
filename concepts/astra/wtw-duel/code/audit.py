"""Group 500 ms intervals by 5-band shape error; compare independent cues."""
import numpy as np
from score import db,mean,sr
import mimi

def residual(x,ref,b,a,hy,hr):
    h,g,p,hz,ii=hr
    v=(h>-70)&(hz<=2000)
    ok=(a['wide'].max(1)>-60)
    good=ok[:,None]&(a['b']>-80)
    d=b['b']-a['b']
    center=(d*good).sum(1)/np.maximum(1,good.sum(1))
    def rowerr(z,mask):
        return np.sum(np.abs(z)*mask,axis=1)/np.maximum(1,mask.sum(1))
    def fine(y):
        # 40 ms log spectrum, 25 Hz grid, remove mean to inspect local detail.
        frames=np.lib.stride_tricks.sliding_window_view(np.pad(y,(360,360)),960)[::240]
        return db((abs(np.fft.rfft(frames*np.hanning(960)))[:,6:421]/240)**2)
    base=fine(ref)
    detail=fine(x)-base
    mask=base>-75
    detail-=((detail*mask).sum(1)/np.maximum(mask.sum(1),1))[:,None]
    motion=lambda y:np.abs(np.diff(np.maximum(-60,mimi.high(y)),prepend=-60))
    delta=abs(motion(x)-motion(ref))[:2*len(ok)].reshape(-1,2).mean(1)
    phase=abs(np.angle(np.exp(1j*(hy[2]-p))))[:,1:8]
    pv=v[:,1:8]&(h[:,:1]>-60)
    eps=rowerr((hy[0]-hy[1])-(h-g),v)
    angles=rowerr(phase,pv)
    at=np.full((len(ok),2),np.nan)
    at[ii[v.any(1)],0]=eps[v.any(1)]
    at[ii[pv.any(1)],1]=angles[pv.any(1)]
    r=np.column_stack((rowerr(d-center[:,None],good),rowerr(detail,mask),delta,at))
    r[~good.any(1)]=np.nan
    r[~mask.any(1),1]=np.nan
    return r

def analyze(errors):
    out={}
    for name in ['Astra','Carbon']:
        rows=[]
        for i in range(0,len(errors[name])-49,50):
            both=np.stack([errors[k][i:i+50] for k in ('World',name)])
            m=np.isfinite(both[0,:,0])
            if m.sum()<15:continue
            loss=both[1]-both[0]
            diff=np.mean(loss[m,0])
            rows.append((i,('World' if diff>.25 else name if diff<-.25 else 'tie'),loss))
        groups={}
        for group in ['World',name,'tie']:
            selected=[r for r in rows if r[1]==group]
            if not selected:continue
            losses=np.concatenate([r[2] for r in selected])
            groups[group]=dict(count=len(selected),example_s=max(selected,key=lambda r:abs(np.nanmean(r[2][:,0])))[0]/100,
                delta=[mean(z[np.isfinite(z)]) for z in losses.T])
        out[name]=groups
    return out
