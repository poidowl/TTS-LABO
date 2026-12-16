"""Offline single-glide KOE1 experiment. See README for limitations."""
import numpy as np
import subprocess, sys, struct
from scipy.io.wavfile import read,write
from scipy.signal import resample_poly
from scipy.ndimage import gaussian_filter1d as smooth
from pathlib import Path

sr=24000
def erb(f):return np.log1p(.00437*f)
def amp(x):return np.sqrt(np.mean(x**2)+1e-20)
def synth(data,ph=True,attack=True,shim=False):
 m=np.frombuffer(data,'u1',offset=16).reshape(-1,52).astype(float)
 f=(m[:,0]+256*m[:,1])/32
 # SE probe: use the longest continuous voiced run. A separate late F0 island does not initiate another vowel.
 groups=np.where(np.diff(np.r_[False,f>60,False]))[0].reshape(-1,2)
 if not len(groups): raise ValueError("no voiced run")
 a,b=max(groups,key=lambda r:r[1]-r[0])
 if b-a<10 or len(m)-b<5: raise ValueError("need 10 voiced frames and 5 release frames")
 n=len(m)*240; t=(np.arange(n)+.5)/240-.5
 ii=np.arange(a,b);f=f[a:b];h=np.arange(1,9)
 fh=f[:,None]*h
 grid=np.linspace(erb(70),erb(10800),28)
 db=m[a:b,4:32]/2-95
 mag=10**(np.array([np.interp(erb(k),grid,row) for k,row in zip(fh,db)])/20)
 bins=np.arange(257)*sr/512
 lg=np.array([np.interp(erb(bins),grid,row) for row in db])*np.log(10)/20
 c=np.fft.irfft(lg);c[:,1:256]*=2;c[:,257:]=0
 mp=np.fft.rfft(c).imag
 psi=np.array([np.interp(k,bins,row) for k,row in zip(fh,mp)])
 if ph:psi+=(m[a:b,32:40]/128-1)*np.pi
 psi=np.unwrap(psi-psi[:,0:1]*h,axis=0)
 ft=np.interp(t,ii,smooth(f,.45,mode='nearest'))
 th=(np.cumsum(ft)-ft/2)*2*np.pi/sr
 angles=[]
 body=np.zeros(n)
 for k in range(8):
  offset=np.interp(t,ii,psi[:,k])
  angles.append((k+1)*th+offset)
  body+=np.interp(t,ii,mag[:,k])*np.cos((k+1)*th+offset)
 env=np.clip((t-a+1.25)/1.0,0,1)*np.clip((b-t)/3,0,1)
 body*=np.sin(env*np.pi/2)**2
 if shim:
  rough=np.interp(t,ii,m[a:b,3]/255)
  body*=1+.45*rough*np.sin(th*.5)
 if attack:
  u=body.reshape(-1,2,120);e=(u*u).sum(-1)
  q=(e[:,0]+1e-15)/(e.sum(1)+2e-15)
  d=np.clip(m[:,2]/255,.03,.97)
  ratio=np.clip(.5*np.log(d*(1-q)/((1-d)*q)),-.85,.85)
  body*=np.exp(np.interp(t,ii,ratio[a:b])*.7*np.sin((t+.5)*2*np.pi))
 # Resonant decay: stable pitch plateau in score, preserve harmonic colour using several detuned modes
 k=np.argmax(np.convolve(f,np.ones(10)/10,'valid'))
 ix=slice(k,k+10); root=np.median(f[ix]); weights=np.median(mag[ix],axis=0)
 tail=np.zeros(n);age=np.maximum(0,(t-(a+k+5))*.01)
 for j in range(4):
  for r in range(-8,9):
   tail+=weights[j]*(1 if r==0 else .24)*np.cos(2*np.pi*(root*(j+1)+r*(7.17+j*1.31)+r*r*.31)*age+2.31*r*r+j+1.7*r)
 tail*=np.exp(-age/.26)*np.clip((t-b+27)/23,0,1)**2
 tail*=amp(body[(b-7)*240:(b-4)*240])*.55/amp(tail[b*240:(b+5)*240])
 u=tail.reshape(-1,240);v=np.linalg.norm(u,axis=1)
 g=smooth(v,3)
 tail*=np.interp(t,np.arange(len(v)),np.clip(g/(v+1e-12),.55,1.7))
 return body,tail,ft,b,angles

def fuse(body,tail,ft,b,angles):
 # Follow the nearest low harmonic through release.
 t=np.arange(len(body))/sr
 end=b*.01
 age=np.maximum(0,t-end+.025)
 root=np.median(np.sort(ft)[-2400:])
 ratio=round(root/ft[-1])
 if not 1<=ratio<=2: raise ValueError("release ratio outside probe range")
 fade=np.sin(np.clip((t-end+.1)/.07,0,1)*np.pi/2)**2
 wave=np.zeros(len(body))
 for j in range(1,5):
  phase0=angles[j*ratio-1]
  spread=sum(np.cos(phase0+2*np.pi*(r*(7+j)+.31*r*r)*age) for r in range(-6,7))/13
  wave+=([1,.36,.15,.06][j-1])*(.24*np.cos(phase0)+.76*spread)
 def level(z):return np.sqrt(smooth(z*z,150)+1e-17)
 # Keep the original release energy, with smooth handover from the direct sound.
 wet=wave*fade*level(tail)/level(wave)
 mix=body+wet
 mix*=np.sqrt(level(body)**2+(fade*level(tail))**2)/level(mix)
 return mix

def render(code,data):
 js=code+"""
import fs from 'node:fs'
const b=fs.readFileSync(0)
const y=renderHanabi(b,{preset:'hitotsubu',skyLowSwell:0,skyMidScatter:0,maxTailSec:0.18})
fs.writeFileSync(1,Buffer.from(y.samples.slice(0,(b.length-16)/52*480).buffer))
"""
 return resample_poly(np.frombuffer(subprocess.check_output(
  ['node','--input-type=module','-e',js],input=data),'<f4').astype(float),1,2)

def probe(data,renderer):
 if len(data)<16 or (len(data)-16)%52 or struct.unpack('<4sHIIH',data[:16])!=(
    b'KOE1',1,sr,(len(data)-16)//52*240,240):
  raise ValueError("requires full 10 ms rows at 24 kHz")
 code=renderer.read_text()
 for key in ('../koe/src/koe_codec.mjs','out[i] *= gain','const VOICED_BUS_SCALE = 155.0'):
  if code.count(key)!=1: raise ValueError("use the pinned renderer")
 code=code.replace('../koe/src/koe_codec.mjs',(renderer.parent/'../koe/src/koe_codec.mjs').resolve().as_uri())
 o=render(code,data)
 for label,sl in [('attack',slice(2,3)),('shimmer',slice(3,4)),('phase',slice(32,40))]:
  v=np.frombuffer(data,'u1',offset=16).reshape(-1,52).copy()
  v[:,sl]^=255
  print(label,'baseline unchanged',np.array_equal(o,render(code,data[:16]+v.tobytes())))
 raw=code.replace('out[i] *= gain','out[i] *= 1')
 r=render(raw,data)
 if not np.dot(r,r): raise ValueError("silent render")
 air=render(raw.replace('const VOICED_BUS_SCALE = 155.0','const VOICED_BUS_SCALE = 0'),data)*np.dot(r,o)/np.dot(r,r)
 body,tail,ft,b,angles=synth(data)
 if len(body)<8640 or amp(body[4800:8640])<1e-8: raise ValueError("need active 200–360 ms calibration")
 gain=amp((o-air)[4800:8640])/amp(body[4800:8640])
 return dict(dry=o,release=air+gain*(body+tail),fused=air+gain*fuse(body,tail,ft,b,angles))

def measure(y,start,stop):
 # 40 ms Hann, 2 ms steps, 5 Hz grid. Sum power before taking ratios.
 frames=np.lib.stride_tricks.sliding_window_view(np.pad(y,480),960)[start*24:stop*24:48]
 q=abs(np.fft.rfft(frames*np.hanning(960),4800))**2
 if q.sum()==0: return None
 return [round(float(100*q[:,i//5:j//5].sum()/q.sum()),2)
         for i,j in [(570,670),(1190,1310),(3000,12000)]]

if __name__=='__main__':
 score,renderer,out,ref=map(Path,sys.argv[1:])
 versions=probe(score.read_bytes(),renderer)
 rate,x=read(ref)
 x=x.astype(float)
 if x.ndim==2: x=x.mean(1)
 x=resample_poly(x,sr,rate)
 if len(x)!=len(versions['dry']) or len(x)<26400: raise ValueError("align reference and score, minimum 1.1 s")
 out.mkdir(exist_ok=False)
 scale=min(28000/max(abs(versions['release'])),32766/max(max(abs(y)) for y in versions.values()))
 for name,y in versions.items(): write(out/(name+'.wav'),sr,np.rint(scale*y).astype('<i2'))
 for name,y in dict(reference=x,**versions).items():
  print(name,measure(y,400,700),measure(y,800,1100))
