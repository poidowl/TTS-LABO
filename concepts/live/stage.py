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
    engine=mx.ak.Engine()
    # Each worker has a different bank. Never query a sentence in its bank.
    if not 0 <= panel < 12: raise ValueError('panel')
    # Cross clauses, with no overlap of full prompts with the bank.
    intros=['今日の見どころを紹介します。','投票を締め切る前に、','審査員の皆さん、','残り十秒です。','それでは特別に、','今日もお付き合いください。','皆さんの声が届きました。','同点になりましたので、','最初の一言を覚えていますか。','会場の空気が変わりましたね。','驚いた方も多いでしょう。','休憩の前に、']
    actions=['ここで一度手を止めて、','今日の対決を振り返って、','今の質問を思い出して、','拍手の大きさを参考に、','よく考えてから、','最初の答えと比べながら、','こちらの画面を見ながら、','二人で相談してから、']
    endings=['次の一手を決めてください。','もう一度説明してもらえますか。','感想をひとつ聞かせてください。','どちらが好きか教えてください。','結果を予想してみましょう。']
    prompts=[intros[panel]+a+b for a in actions for b in endings]
    if set(prompts).intersection(cases):raise ValueError('overlap')
    cases=prompts
    params=[(.065,0),(.15,0),(.065,.15),(.095,.05)]
    edits=np.zeros(len(params),dtype=int)
    links=[]
    def compare(i):
        query=engine.create_audio_query(cases[i],69)
        line=mx.ak.rows(query.accent_phrases)
        starts=[a for key,a,b,c in mx.grid(line) if key[0]]
        packets=[]
        template=None
        for index,(cost,pitch) in enumerate(params):
            trace=[]
            data,hits,total=mx.compile_line(bank,line,trace,continuity=5,
                                            pitch_weight=10,template=template)
            if not hits: raise ValueError('empty')
            # Coverage is path-independent. Keep pilot gaps and header identical.
            if template is None: template=data
            settings=(cost,pitch) # replacement penalty, context cost
            packet,stats=joins.optimize(data,bank,line,trace,*settings)
            edits[index]+=stats[3]
            if index==0:links.append(stats[2])
            packets.append(packet)
        ref=features(mx.ak.audio(engine.synthesis(query,69)),24000)
        scores={p:measure(mx.play(p),ref,starts) for p in set(packets)}
        return np.stack([scores[p] for p in packets]),np.array([p!=packets[0] for p in packets])

    values,distinct=zip(*(compare(i) for i in range(len(cases))))
    t=np.stack(values)
    if not np.isfinite(t).all():raise ValueError('invalid')
    d=t[:,1:]-t[:,:1]
    print(json.dumps(dict(edits=edits.tolist(),links=sum(links),panel=panel,side=side,n=len(t),params=params,changed=np.sum(distinct,0)[1:].tolist(),
        delta=d.mean(0).round(7).tolist(),wins=(d<0).sum(0).tolist(),losses=(d>0).sum(0).tolist(),
        tail=np.sort(d,axis=0)[-4:].mean(0).round(6).tolist(),worst=d.argmax(0).tolist(),peak=d.max(0).round(5).tolist()),separators=(',',':')),flush=True)

if __name__=='__main__':
    run(*map(int,sys.argv[1:]))
