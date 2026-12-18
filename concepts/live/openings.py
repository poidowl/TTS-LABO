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
    # Only the opening is reused. Each comparison bank adds the same endings.
    left=['審査の結果は','続いての質問は','本日のゲストは','今回のテーマは','皆さんの予想は',
          '最後の挑戦は','画面の数字は','次の発表は','最初の一票は','二人の答えは']
    other=['先ほどの映像は','得点の内訳は','昨日の試合は','来週の企画は','今日のお便りは',
           'こちらの写真は','前半の記録は','司会の感想は','残りの時間は','新しい情報は']
    held=['まもなく届きます。','少し難しいですよ。','あとで登場します。','春の思い出です。','当たりましたか。',
          '一度きりです。','何を表すでしょうか。','休憩のあとです。','青に入りました。','一致するでしょうか。']
    shared=['後ほど紹介します。','こちらです。','いかがでしたか。','まだ秘密です。','もう出ていますね。',
            'お楽しみに。','変わりません。','覚えていますか。','確認中です。','気になりますね。']
    def pair(a,b):return [l+'、'+r for l,r in zip(a,b)]
    prompts=pair(left,held)
    controls=pair(other,shared)
    related=pair(left,shared)
    if len(set(cases+prompts+related+controls))!=1030: raise ValueError('overlap')
    def extend(lines):
        extra={}
        for i,text in enumerate(lines):
            q=engine.create_audio_query(text,69)
            mx.learn(extra,mx.ak.rows(q.accent_phrases),mx.ak.audio(engine.synthesis(q,69)),1000+i)
        return {k:bank.get(k,[])+extra.get(k,[]) for k in bank.keys()|extra.keys()}
    banks=[bank,extend(controls),extend(related)]
    def compare(text):
        query=engine.create_audio_query(text,69)
        line=mx.ak.rows(query.accent_phrases)
        grid=list(mx.grid(line))
        starts=[a for key,a,b,c in grid if key[0]]
        packets=[]
        uses=[]
        template=None
        for pool in banks:
            trace=[]
            data,hits,total=mx.compile_line(pool,line,trace,continuity=5,pitch_weight=10,template=template)
            if not hits: raise ValueError('empty')
            if template is None:
                template=data
            packet,_=joins.optimize(data,pool,line,trace,.065,0)
            packets.append(packet)
            uses.append(sum(t['source']>=1000 for t in trace))
        target=mx.ak.audio(engine.synthesis(query,69))
        ref=features(target,24000)
        boundaries=[a for (key,a,b,ctx) in grid[1:] if ctx[0]=='pau']
        if len(boundaries)!=1:raise ValueError('need one pause')
        cut=boundaries[0]
        def score(p):
            audio=mx.play(p)
            whole=measure(audio,ref,starts)
            # Independent normalization of the previously unseen ending.
            suffix=measure(audio[480*cut:],features(target[240*cut:],24000),
                           [s-cut for s in starts if s>=cut])
            return np.r_[whole,suffix]
        scores=np.stack([score(p) for p in packets])
        return scores,[packets[0]!=p for p in packets[1:]],uses
    values,distinct,uses=zip(*(compare(t) for t in prompts))
    t=np.stack(values)
    if not np.isfinite(t).all():raise ValueError('invalid')
    d=t[:,1:]-t[:,:1]
    print(json.dumps(dict(panel=panel,side=side,n=len(t),params=[[.065,0]]*3,
        groups=['base','unrelated','opening_only'],regions=['whole','suffix'],selected_before_join=np.sum(uses,0).tolist(),
        changed=np.sum(distinct,0).tolist(),delta=d.mean(0).round(7).tolist(),
        wins=(d<0).sum(0).tolist(),losses=(d>0).sum(0).tolist(),
        tail=d.max(0).round(7).tolist()),separators=(',',':')),flush=True)

if __name__=='__main__':
    run(*map(int,sys.argv[1:]))
