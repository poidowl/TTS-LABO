"""Offline paired search. No bank changes, no audio export, no station writes."""
import sys, json, hashlib
import maxi2 as mx
import joins
from maxi2 import np

def features(x,rate):
    step=rate//100
    frames=x[:len(x)//step*step].reshape(-1,step)
    power=abs(np.fft.rfft(frames*np.hanning(step)))[:,:110]**2
    bands=np.sqrt(power.reshape(len(power),22,5).sum(2))
    return bands/max(np.linalg.norm(bands),1e-12)*np.sqrt(len(bands))

def measure(audio,ref,starts):
    f=features(audio,48000)
    n=min(len(f),len(ref))
    if abs(len(f)-len(ref))>2 or n<5: raise ValueError('length')
    delta=f[:n]-ref[:n]
    outline=np.linalg.norm(delta,axis=1)
    motion=np.linalg.norm(np.diff(delta,axis=0),axis=1)
    attack=[motion[i] for s in starts for i in range(s-1,s+3) if 0<=i<n-1]
    return np.array([outline.mean(),motion.mean(),np.mean(attack) if attack else motion.mean()])

def run(side,panel):
    if side not in (0,1): raise ValueError('args')
    cases=(mx.pilot/'cases.txt').read_text().splitlines()
    if len(set(cases))!=1000: raise ValueError('duplicates')
    bank={}
    group=lambda i:(i//100+i//10%10+i%10)%2
    ids=[i for i in range(1000) if group(i)==side]
    for i in ids:
        row=json.loads((mx.root/f'maxi-v1-{side}'/f'{i:04d}.json').read_bytes())
        if row['hash']!=hashlib.sha256(cases[i].encode()).hexdigest(): raise ValueError('shard')
        for key,ctx,a,b,raw in row['units']:
            bank.setdefault(tuple(key),[]).append((ctx,i,a,b,np.frombuffer(bytes.fromhex(raw),'u1').reshape(-1,132)))
    # Exclude earlier smoke tests. No sentence scored against its own units.
    held=[i for i in range(1000) if group(i)!=side]
    held=[i for j,i in enumerate(held) if j%25]
    np.random.default_rng(812).shuffle(held)
    engine=mx.ak.Engine()
    # Each worker has a different bank. Never query a sentence in its bank.
    if not 0 <= panel < 12: raise ValueError('panel')
    cases=[cases[i] for i in held[40*panel:40*(panel+1)]]
    if len(set(cases)) != 40: raise ValueError('panel size')
    params=[(.065,0),(.15,0),(.065,.05),(.065,.15),(.095,.05),(.045,.05)]
    def compare(i):
        query=engine.create_audio_query(cases[i],69)
        line=mx.ak.rows(query.accent_phrases)
        starts=[a for key,a,b,c in mx.grid(line) if key[0]]
        packets=[]
        template=None
        for cost,pitch in params:
            trace=[]
            data,hits,total=mx.compile_line(bank,line,trace,continuity=5,
                                            pitch_weight=10,template=template)
            if not hits: raise ValueError('empty')
            # Coverage is path-independent. Keep pilot gaps and header identical.
            if template is None: template=data
            settings=(cost,pitch) # replacement penalty, context cost
            packets.append(joins.optimize(data,bank,line,trace,*settings)[0])
        ref=features(mx.ak.audio(engine.synthesis(query,69)),24000)
        scores={p:measure(mx.play(p),ref,starts) for p in set(packets)}
        return np.stack([scores[p] for p in packets]),np.array([p!=packets[0] for p in packets])

    values,distinct=zip(*(compare(i) for i in range(len(cases))))
    t=np.stack(values)
    if not np.isfinite(t).all():raise ValueError('invalid')
    d=t[:,1:]-t[:,:1]
    print(json.dumps(dict(panel=panel,side=side,n=len(t),params=params,changed=np.sum(distinct,0)[1:].tolist(),
        delta=d.mean(0).round(7).tolist(),wins=(d<0).sum(0).tolist(),losses=(d>0).sum(0).tolist(),
        tail=np.sort(d,axis=0)[-4:].mean(0).round(6).tolist(),worst=d.argmax(0).tolist(),peak=d.max(0).round(5).tolist()),separators=(',',':')),flush=True)

if __name__=='__main__':
    run(*map(int,sys.argv[1:]))
