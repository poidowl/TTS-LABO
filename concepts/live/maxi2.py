"""Private, query-assisted FS01 unit compiler. Only counts leave the machine."""
import os,sys,hashlib,json,subprocess,struct,time
from pathlib import Path
os.umask(0o077)
sys.dont_write_bytecode=True
for key in ('OPENBLAS_NUM_THREADS','OMP_NUM_THREADS','MKL_NUM_THREADS'):
 os.environ[key]='1'
root=Path(os.environ['NUKUMI_PRIVATE_VOICE_DIR']).resolve()
venv=root/'.venv'
if (venv/'bin/python3').is_file() and Path(sys.prefix)!=venv:
 os.execv(str(venv/'bin/python3'),['python3','-B',*sys.argv])
pilot=root/'pilot'
for name,digest in [('local.py','172a612689ca318bde105e377ce88f94701baaf8a2ba4750a5272b6c3628fa04'),('spark.cjs','5f9b475ef07bdaad8ccd704ef47193841d8a5808739641e0182298ecec66faa0'),('cases.txt','faad644ec57a478fdb74520687e3334d25929e07c812d9352aa773babeff1b20')]:
 if hashlib.sha256((pilot/name).read_bytes()).hexdigest()!=digest: raise RuntimeError('pack version')
sys.path.insert(0,str(pilot))
import local as ak
import numpy as np
def encode(x):
 # 24 kHz analysis, 48 kHz synthesis. The centre and FFT bins coincide.
 n=(len(x)+239)//240
 z=np.lib.stride_tricks.sliding_window_view(np.pad(x,(120,480)),480)[::240][:n].copy()
 w=np.hanning(481)[:-1];t=(np.arange(480)-240)/24000
 rows=np.zeros((n,132),dtype=np.uint8)
 def level(v):return np.clip(np.rint(40*np.log10(np.maximum(v,1e-9))+210),0,255).astype('u1')
 for h in range(24):
  p=np.log(abs(np.fft.rfft(z*w,1024)) + 1e-14)
  k=p[:,3:501].argmax(1)+3
  a,b,c=p[np.arange(n)[:,None],k[:,None]+[-1,0,1]].T
  f=np.rint((k+np.clip(.5*(a-c)/(a-2*b+c+1e-15),-.5,.5))*24000/1024*4).astype('<u2')
  osc=np.exp((2j*np.pi/4)*f[:,None]*t)
  coef=(z*w*osc.conj()).sum(1)/120
  mag=level(abs(coef));ph=np.rint(np.angle(coef)*128/np.pi).astype('u1')
  rows[:,4*h:4*h+4]=np.stack([f%256,f//256,mag,ph],1)*(mag[:,None]>0)
  z-=(np.where(mag,10**((mag.astype(float)-210)/40),0)*np.exp(1j*np.pi*ph/128))[:,None].__mul__(osc).real
 power=abs(np.fft.rfft(z*w))**2*2/(480*(w@w))
 edges=400*30**(np.arange(37)/36)-200
 for j,(a,b) in enumerate(zip(edges,edges[1:])):
  rows[:,96+j]=level(np.sqrt(power[:,int(np.ceil(a/50)):int(np.ceil(b/50))].sum(1)))
 return b'FS01'+np.array([48000,len(x)*2,n],'<u4').tobytes()+rows.tobytes()

def grid(line):
 t=9
 for j,m in enumerate(line):
  start=round(t*256/240)
  t+=round(m[3]*93.75)+round(m[4]*93.75)
  end=round(t*256/240)
  if m[2]=='pau':continue
  prev=line[j-1][2] if j else 'pau'
  nxt=(line[j+1][1] or line[j+1][2]) if j+1<len(line) else 'pau'
  yield (m[1],m[2]),start,end,(prev,nxt,m[5],m[6]==0,m[6]==m[7]-1)

def unpack(data):
 return np.frombuffer(data,'u1',offset=16).reshape(-1,132)

def learn(bank,line,wav,source):
 frames=unpack(encode(wav))
 for key,a,b,ctx in grid(line):
  if b>a and b<=len(frames):
   bank.setdefault(key,[]).append((ctx,source,a,b,frames[a:b].copy()))

def rank(unit,ctx,n):
 (l,r,h,s,e),_,a,b,_=unit
 L,R,H,S,E=ctx
 return 3*(l!=L)+3*(r!=R)+abs(b-a-n)*.32+10*abs(h-H)+1.2*(s!=S)+1.6*(e!=E)

def compile_line(bank,line,trace=None,*,continuity=5,pitch_weight=10,template=None,unit_cost=None):
 # Keep the pilot's own synthesis for uncovered moras, including rare loan sounds.
 if template is None:
  base=ak.score(line,'guide')
  import tempfile
  with tempfile.TemporaryDirectory(dir=root) as d:
   path=Path(d)/'base.koe'
   ak.render(base,path)
   code=path.read_bytes()
 else:
  code=template
 def fit(u,ctx,n,a):
  extra=unit_cost(u,a,n) if unit_cost is not None else 0.
  return rank(u,ctx,n)+(pitch_weight-10)*abs(u[0][2]-ctx[2])+extra
 size=struct.unpack_from('<I',code,12)[0]
 result=unpack(code[:16+132*size]).copy()
 hits=total=0
 chain=[]
 for key,a,b,ctx in grid(line):
  total+=1
  pool=bank.get(key,[])
  if not pool or b<=a or b>size:continue
  cand=sorted(pool,key=lambda u:fit(u,ctx,b-a,a))[:24]
  last=chain[-1][2] if chain and chain[-1][1]==a else []
  choices=[]
  for u in cand:
   extra,back=min(((cost+(0 if v[1]==u[1] and v[3]==u[2] else continuity),i) for i,(cost,v,_) in enumerate(last)),default=(0,None))
   choices.append((extra+fit(u,ctx,b-a,a),u,back))
  chain.append((a,b,choices))
  hits+=1
 back=None
 for a,b,choices in reversed(chain):
  if back is None:back=min(range(len(choices)),key=lambda i:choices[i][0])
  _,u,back=choices[back]
  if trace is not None:
   trace.append(dict(output=[a,b],source=int(u[1]),frames=[u[2],u[3]]))
  rows=u[-1]
  result[a:b]=rows[np.floor((np.arange(b-a)+.5)*len(rows)/(b-a)).astype(int)]
 return code[:16]+result.tobytes(),hits,total

def play(data, *, normalize=True):
 script="const pcm=require(process.argv[1])(require('fs').readFileSync(0),{restartAfterRest:true});process.stdout.write(Buffer.from(pcm.buffer))"
 x=np.frombuffer(subprocess.check_output(['node','-e',script,str(pilot/'spark.cjs')],input=data,stderr=subprocess.PIPE),'<f4')
 if not np.isfinite(x).all() or np.std(x)<1e-6:raise ValueError('render')
 if not normalize: return x
 return x*min(.78/np.max(abs(x)),.06/np.std(x))

def experiment(engine,ids,tests,folder,style):
 bank={}
 for i,text in ids:
  path=folder/('%04d.json'%i)
  fingerprint=hashlib.sha256(text.encode()).hexdigest()
  if path.exists():
   record=json.loads(path.read_text())
   if record['hash']!=fingerprint:raise ValueError('version')
   for key,ctx,a,b,hexdata in record['units']:
    bank.setdefault(tuple(key),[]).append((ctx,i,a,b,np.frombuffer(bytes.fromhex(hexdata),'u1').reshape(-1,132)))
   continue
  q=engine.create_audio_query(text,style)
  part={}
  learn(part,ak.rows(q.accent_phrases),ak.audio(engine.synthesis(q,style)),i)
  units=[]
  for key,pool in part.items():
   bank.setdefault(key,[]).extend(pool)
   units.extend((key,ctx,a,b,x.tobytes().hex()) for ctx,_,a,b,x in pool)
  tmp=path.with_suffix('.tmp')
  tmp.write_text(json.dumps(dict(hash=fingerprint,units=units)))
  tmp.replace(path)
 report=dict(train=len(ids),units=sum(map(len,bank.values())),types=len(bank),tested=0,hits=0,moras=0)
 errors=[]
 for i,text in tests:
  if any(s==text for _,s in ids):raise ValueError('overlap')
  q=engine.create_audio_query(text,style)
  line=ak.rows(q.accent_phrases)
  data,hits,total=compile_line(bank,line)
  path=folder/('test-%04d.koe'%i)
  path.write_bytes(data)
  x=play(path.read_bytes())
  y=ak.audio(engine.synthesis(q,style))
  def shape(z):
   frames=z[:len(z)//240*240].reshape(-1,240)
   return np.abs(np.fft.rfft(frames*np.hanning(240)))
  a,b=shape(x[::2]),shape(y)
  n=min(len(a),len(b))
  errors.append(float(np.linalg.norm(a[:n]/np.linalg.norm(a)-b[:n]/np.linalg.norm(b))))
  report['tested']+=1
  report['hits']+=hits
  report['moras']+=total
 report['median_distance']=round(float(np.median(errors)),5)
 report['worst_id']=tests[int(np.argmax(errors))][0]
 print(json.dumps(report),flush=True)

if __name__=='__main__':
 cases=list(enumerate((pilot/'cases.txt').read_text().splitlines()))
 if sys.argv[1]=='say':
  bank={}
  for folder in sorted(root.glob('maxi-v1-[01]')):
   for path in sorted(folder.glob('[0-9][0-9][0-9][0-9].json')):
    i=int(path.stem)
    record=json.loads(path.read_text())
    if record['hash']!=hashlib.sha256(cases[i][1].encode()).hexdigest():raise ValueError('version')
    for key,ctx,a,b,hexdata in record['units']:
     bank.setdefault(tuple(key),[]).append((ctx,i,a,b,np.frombuffer(bytes.fromhex(hexdata),'u1').reshape(-1,132)))
  if not bank:raise ValueError('empty bank')
  line=ak.rows(ak.Engine().create_audio_query(sys.stdin.read().strip(),69).accent_phrases)
  data,hits,total=compile_line(bank,line)
  pcm=play(data)
  import wave
  with open(sys.argv[2]+'.koe','xb') as f:f.write(data)
  with open(sys.argv[2]+'.wav','xb') as f:
   with wave.open(f,'wb') as w:
    w.setparams((1,2,48000,0,'NONE','NONE'))
    w.writeframes(np.rint(pcm*32767).astype('<i2').tobytes())
  print(json.dumps(dict(hits=hits,moras=total)))
  sys.exit()
 offset=int(sys.argv[1])
 assert offset in (0,1) and len(set(t for _,t in cases))==1000
 folder=root/('maxi-v1-'+str(offset))
 folder.mkdir(exist_ok=True)
 # Checkerboard split across all three text slots.
 group=lambda i:(i//100+i//10%10+i%10)%2
 experiment(ak.Engine(),[(i,t) for i,t in cases if group(i)==offset],[(i,t) for i,t in cases if group(i)!=offset][::25],folder,69)
