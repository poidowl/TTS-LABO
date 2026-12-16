from pathlib import Path
from fractions import Fraction as F
import numpy as np
import hashlib
def measure(v,f,m):
 raw=Path(f'{v}{f}_{m}').read_bytes()
 y=np.frombuffer(raw,dtype='<f4').astype(float)
 n=1200
 z=np.lib.stride_tricks.sliding_window_view(y,n)[::240]
 p=abs(np.fft.rfft(z*np.hanning(n),axis=1))**2
 hz=np.fft.rfftfreq(n,1/24000)
 k=1/.00437
 edges=np.geomspace(70+k,10800+k,29)-k
 a=np.array([p[:,(hz>=lo)&(hz<hi)].sum(1) for lo,hi in zip(edges,edges[1:])]).T[23:-23]**.5
 a/=np.linalg.norm(a,axis=1,keepdims=True)
 x=np.diff(a,axis=0);x-=x.mean(0)
 # Exact dyadics from the centered binary64 features. Same scale in all cases.
 ratios=[[float(w).as_integer_ratio() for w in row] for row in x]
 scale=2**110
 assert len(x)==109 and all(scale%d==0 for row in ratios for _,d in row)
 X=np.array([[n*(scale//d) for n,d in row] for row in ratios],dtype=object)
 G=X.T@X
 t=sum(G.diagonal()); q=sum(w*w for w in G.diagonal()); r=sum(w*w for w in G.flat)-q
 assert q>0 and r>=0
 return (t,q,r,hashlib.sha256(raw).hexdigest())
def dim(s):return F(s[0]**2,s[1]+s[2])
def diag(s):return F(s[1],s[0]**2)
def cross(s):return F(s[2],s[0]**2)
pairs=[(v+str(f),measure(v,f,14),measure(v,f,15)) for f in (200,318,330) for v in 'aiueo']
for name,a,b in pairs:
 print(name,*[round(float(x),4) for x in [dim(a),dim(b),diag(b)-diag(a),cross(b)-cross(a),F(b[0],a[0])]])
for i in [1,2]:
 print('medians',*[float(sorted(key(pair[i]) for pair in pairs)[7]) for key in (dim,diag,cross)])

def lit(s):
 return '⟨%s,%s,%s⟩'%s[:3]
source=Path('Checks.lean').read_text()
with open('Replay.lean','w') as out:
 print(source.split('set_option maxRecDepth')[0].rstrip()+'\n',file=out)
 print('set_option maxRecDepth 10000\nset_option maxHeartbeats 10000000',file=out)
 for name,a,b in pairs:
  print(f'def {name} : Stats × Stats := ({lit(a)}, {lit(b)})',file=out)
 print('def data := ['+', '.join(n for n,_,_ in pairs)+']',file=out)
 print(source[source.index('def below'):].rstrip()+'\n',file=out)
for v in 'aiueo':
 assert len({b[3] for name,a,b in pairs if name.startswith(v)})==1
