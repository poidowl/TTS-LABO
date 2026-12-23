"""Optional independent verification of the two FS01 renders. No files written."""
import json
import sys
import numpy as np

def db(x):return 10*np.log10(np.maximum(1e-25,x))

def spans(mask):
    d=np.diff(np.r_[0,mask,0].astype('int8'))
    return zip(np.flatnonzero(d==1),np.flatnonzero(d==-1))

def shifted(x,before):
    z=np.zeros_like(x[0:1])
    return np.vstack((z,x[:-1])) if before else np.vstack((x[1:],z))
def slope(a,b):return np.divide(2*a*b,a+b,out=np.zeros_like(a),where=a*b>0)
def curve(d,ok,t):
    x=d*ok
    l=slope(shifted(x,True),x)
    r=slope(x,shifted(x,False))
    return (t*t*(3-2*t)*d[...,None]+t*(1-t)**2*l[...,None]-t*t*(1-t)*r[...,None])
def pieces(F,M,P,stride=12):
    # An independent complex representation. Each output of the actual JS
    # decoder is checked against the real part before spectral interpretation.
    t=np.arange(0,480,stride)/480;w=.5-.5*np.cos(np.pi*t)
    h=np.arange(1,25);a=F[:,0:1];df=np.diff(F,axis=0)
    valid=(M>0)&(F<=12000)&(a>=70)&(a<=850)&(abs(F-h*a)<=(h+1)*.125)
    v=np.diff(P,axis=0)-np.pi*.01*(F[1:]+F[:-1])
    dp=np.arctan2(np.sin(v),np.cos(v))
    ok=(valid[:-1]&valid[1:]&(np.maximum(a[1:],a[:-1])<=np.sqrt(2)*np.minimum(a[1:],a[:-1]))&(abs(dp)<np.pi/2))
    ok=ok & ok[:,0:1]
    a0=M[:-1,:,None];a1=M[1:,:,None]
    p0=P[:-1,:,None]+2*np.pi*.01*F[:-1,:,None]*t
    p1=P[1:,:,None]+2*np.pi*.01*F[1:,:,None]*(t-1)
    left=a0*(1-w)*np.exp(1j*p0);right=a1*w*np.exp(1j*p1)
    A=a0*(1-w)+a1*w
    A1=a0+curve(np.diff(M,axis=0),ok,t)
    Z=np.exp(1j*(p0+np.pi*.01*df[...,None]*t*t+curve(dp,ok,t)))
    base=left+right
    options={'stock':base,
             'sweepOnly':left*np.exp(1j*np.pi*.01*df[...,None]*t*t)+right*np.exp(-1j*np.pi*.01*df[...,None]*(1-t)**2),
             'phaseOnly':A*Z,
             'magnitudeOnly':base*np.divide(A1,A,out=np.ones_like(A1),where=A>0),
             'connected':A1*Z}
    return {k:np.where(ok[...,None],x,base) for k,x in options.items()}
def spectrum(F,M,P,before,after):
    acc={}; h=np.arange(1,25)
    edges=[(0,2001),(0,40),(40,70),(70,130),(80,120),(130,190),(190,310),(310,750)]
    worst=0; active=0
    for a,b in spans(F[:,0]>0):
        if b-a<11:continue
        f=F[a:b];g=pieces(f,M[a:b],P[a:b])
        # Weighted least squares under f_k = k*f0 with constant Hz quantization.
        hz=(f*h).sum(axis=1)/np.sum((f>0)*h*h,axis=1)
        u=np.arange(0,480,12)/480
        integ=np.r_[0,np.cumsum(.005*(hz[1:]+hz[:-1]))]
        theta=2*np.pi*(integ[:-1,None]+.01*hz[:-1,None]*u+.005*np.diff(hz)[:,None]*u*u)
        L=theta.size; bins=np.abs(np.fft.fftfreq(L,1/4000))
        demod=np.exp(-1j*h[None,:,None]*theta[:,None,:])*np.hanning(L).reshape(-1,1,40)
        for k,y in [('stock',before),('connected',after)]:
            predicted=g[k].sum(axis=1).real.ravel().astype('<f4')
            observed=y[240+a*480:240+(b-1)*480:12]
            worst=max(worst,float(np.max(abs(predicted-observed))))
        active+=b-a-1
        for k,z in g.items():
            x=(z*demod).transpose(1,0,2).reshape(24,-1)
            p=np.abs(np.fft.fft(x,axis=1))**2/L
            acc.setdefault(k,[]).append(np.array([p[:,(bins>=lo)&(bins<hi)].sum(axis=1) for lo,hi in edges]))
    if not acc:return None
    if worst>=1e-6:raise ValueError('JS と解析用の合成結果が一致しません')
    r={'runs':len(acc['stock']),'totalHopPairs':int(active),'maxProbeError':worst,
       'offsetBandsHz':edges[1:],'relativeDb':{}}
    for k,v in acc.items():
        g=np.sum(v,axis=0)
        r['relativeDb'][k]={}
        for name,ix in [('all',slice(None)),('H1',slice(0,1)),('H2',slice(1,2)),('H3plus',slice(2,None))]:
            en=g[:,ix].sum(axis=1)
            r['relativeDb'][k][name]=db(en[1:]/en[0]).tolist() if en[0]>1e-25 else None
    e=lambda k:np.array(acc[k])[:,3,:].sum(axis=1)
    r['runReductionDb70to130']=[float(db(x/y)) if min(x,y)>1e-25 else None for x,y in zip(e('stock'),e('connected'))]
    return r
def modulation(y,unit,good):
    t=np.arange(960)-480;win=.5+.5*np.cos(t*np.pi/480)
    def windows(a):return np.lib.stride_tricks.sliding_window_view(np.pad(a,(240,240)),960)[::480][good]
    if not np.any(y):return None
    d=windows(unit);x=np.stack((np.ones(d.shape),np.broadcast_to(t/480,d.shape),d.real,d.imag),axis=1)
    b=windows(y*y);m=np.linalg.solve((x*win)@x.transpose(0,2,1),(x*win)@b[:,:,None])[:,:,0]
    return float(abs(np.mean((m[:,2]+1j*m[:,3])/np.maximum(m[:,0],1e-15))))
def main():
    # Fixed order binary IPC from fs01.mjs. No persisted score or waveform.
    data=sys.stdin.buffer.read()
    n=int.from_bytes(data[12:16],"little")
    end=16+132*n
    if not (0<n<=3000 and len(data)==end+6*480*n*4+n*3*8):
        raise ValueError("invalid frame count")
    u=np.frombuffer(data,np.uint8,n*132,16).reshape(n,132)
    f=(u[:,0:96:4].astype(float)+u[:,1:96:4].astype(float)*256)*.25
    q=u[:,2:96:4].astype(float)
    m=np.where((f>0)&(q>0),10**((q-210)/40),0)
    f[m==0]=0
    p=u[:,3:96:4]*np.pi/128
    stock,connected,tone,newtone,breath,zero=np.frombuffer(data,'<f4',480*n*6,end).reshape(6,-1).astype(float)
    stats=np.frombuffer(data,'<f8',3*n,end+6*480*n*4).reshape(n,3)
    result={'spectrum':spectrum(f,m,p,tone,newtone)}
    lock=(stats[:,0]>.57)&(stats[:,2]==0)&(f[:,0]>0)
    good=lock&np.r_[False,lock[:-1]]&np.r_[lock[1:],False]
    result['stableFrames']=int(good.sum())
    result['sync']=None
    if good.any():
        hz=f[:,0];ph=p[:,0];amp=m[:,0]
        t=np.arange(480)/480;w=.5-.5*np.cos(np.pi*t)
        z0=(1-w)*amp[:-1,None]*np.exp(1j*(ph[:-1,None]+2*np.pi*.01*hz[:-1,None]*t))
        z1=w*amp[1:,None]*np.exp(1j*(ph[1:,None]+2*np.pi*.01*hz[1:,None]*(t-1)))
        z=np.pad((z0+z1).ravel(),240)
        unit=z/np.maximum(abs(z),1e-15)
        result['sync']={key:modulation(wave,unit,good) for key,wave in
                        [('stock',stock-tone),('connected',connected-newtone),
                         ('breath',breath-tone),('zero',zero-tone)]}
    print(json.dumps(result,allow_nan=False))

if __name__=='__main__':main()
