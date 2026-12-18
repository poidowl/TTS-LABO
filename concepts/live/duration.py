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
    if panel != 0: raise ValueError('panel')
    engine=mx.ak.Engine()
    prompts=[
        '書き出しの速さを比べてみましょう。','聞き取りにくかった箇所を教えてください。','次の対決まで少し休憩です。','それでは判定をお願いします。','こちらの席にお越しください。',
        '結果が出たらすぐにお伝えします。','ちょっと待ってくださいね。','どちらの答えが正しかったでしょうか。','拍手でお迎えください。','このあとも引き続きお楽しみください。',
        '本日の得点を確認します。','最初の質問をもう一度読みます。','昨日の記録を更新しました。','お便りを紹介しましょう。','次の順番を決めてください。',
        '発表まであと少しです。','そろそろ始めてもいいですか。','話を聞いてみましょう。','二人の意見が一致しました。','明日もよろしくお願いします。']
    if set(prompts)&set(cases): raise ValueError('overlap')
    baseline=mx.rank
    def compare(text):
        query=engine.create_audio_query(text,69)
        line=mx.ak.rows(query.accent_phrases)
        grid=list(mx.grid(line))
        starts=[a for key,a,b,c in grid if key[0]]
        target=mx.ak.audio(engine.synthesis(query,69))
        ref=features(target,24000)
        packets=[]
        template=None
        consonants={id(u) for key in bank if key[0] for u in bank[key]}
        for weight in [.32,.8]:
            def rank(u,ctx,n):
                return baseline(u,ctx,n)+((weight-.32)*abs(u[3]-u[2]-n) if id(u) in consonants else 0)
            mx.rank=rank
            try:
                trace=[]
                data,hits,total=mx.compile_line(bank,line,trace,continuity=5,pitch_weight=10,template=template)
                if not hits: raise ValueError('empty')
                if template is None: template=data
                packet,_=joins.optimize(data,bank,line,trace,.065,0)
                packets.append(packet)
            finally:
                mx.rank=baseline
        return np.stack([measure(mx.play(p),ref,starts) for p in packets]),packets[0]!=packets[1]
    values,changed=zip(*(compare(t) for t in prompts))
    d=np.stack(values)[:,1]-np.stack(values)[:,0]
    if not np.isfinite(d).all(): raise ValueError('nonfinite')
    print(json.dumps(dict(panel=panel,side=side,n=len(d),params=[[.065,.32],[.065,.8]],
        changed=[sum(changed)],delta=[d.mean(0).round(7).tolist()],
        wins=[(d<0).sum(0).tolist()],losses=[(d>0).sum(0).tolist()],
        tail=[np.sort(d,axis=0)[-2:].mean(0).round(7).tolist()]),separators=(',',':')),flush=True)

if __name__=='__main__':
    run(*map(int,sys.argv[1:]))
