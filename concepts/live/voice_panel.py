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

def previous(epoch):
    path=mx.Path(__file__).with_name("voice_panel_history.json")
    history=json.loads(path.read_text())
    return [tuple(r["path"][-1]) for r in history if r["epoch"]==epoch-1
            and len(r["path"][-1])==2 and all(0<=x<=1 for x in r["path"][-1])]

def run(side,epoch):
    if side not in (0,1) or not 0<=epoch<100: raise ValueError('args')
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
    batch=held[epoch*40:epoch*40+40]
    if len(batch)!=40: raise ValueError('panel exhausted')
    engine=mx.ak.Engine()
    carry=previous(epoch)
    changed=[]
    def compare(i,params):
        query=engine.create_audio_query(cases[i],69)
        line=mx.ak.rows(query.accent_phrases)
        trace=[]
        data,hits,total=mx.compile_line(bank,line,trace)
        if hits!=total: raise ValueError('missing')
        starts=[a for key,a,b,c in mx.grid(line) if key[0]]
        proposals=[joins.optimize(data,bank,line,trace,*p)[0] for p in params]
        changed.append(len(set(proposals))>1)
        ref=features(mx.ak.audio(engine.synthesis(query,69)),24000)
        scores={}
        for packet in set(proposals):
            scores[packet]=measure(mx.play(packet),ref,starts)
        return np.stack([scores[p] for p in proposals])
    base=(.035,0.)
    best=base
    path=[]
    for j,step in enumerate((.025,.0125,.00625)):
        p,c=best
        choices=list(dict.fromkeys([base,best,*carry,(0.,0.),(.35,.5),(max(0.,p-step),c),(p+step,c),(p,c+4*step),(p,max(0.,c-4*step))]))
        scores=np.mean([compare(i,choices) for i in batch[j*8:j*8+8]],axis=0)
        loss=(scores/np.maximum(scores[0],1e-9)).mean(axis=1)
        best=choices[int(loss.argmin())]
        path.append([round(x,6) for x in best])
    test=np.stack([compare(i,[base,best]) for i in batch[24:]])
    diff=test[:,1]-test[:,0]
    if not np.isfinite(test).all(): raise ValueError('invalid')
    print(json.dumps(dict(epoch=epoch,side=side,search=24,hold=16,path=path,
        distinct=[sum(changed[:24]),sum(changed[24:])],mean=test.mean(0).round(6).tolist(),wins=(diff<0).sum(0).tolist(),
        losses=(diff>0).sum(0).tolist(),worst=diff.max(0).round(6).tolist())))

if __name__=='__main__':
    run(int(sys.argv[1]),int(sys.argv[2]))
