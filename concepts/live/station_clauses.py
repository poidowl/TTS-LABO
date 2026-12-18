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
    left=['はいどうも','ここで','お題は','ボケはマック','ボケはピーシー','ただいま','今の答えは','次のお題は','視聴者さんから','それでは']
    other=['皆さん','こちらで','質問は','司会は一人','本日は晴れ','今から','結果は','次の挑戦は','会場の皆さんから','さっそく']
    held=['今日も元気にお届けします。','次のお題にいきましょう。','春の引っ越しです。','ツッコミはピーシーです。','ツッコミはマックです。','集計しています。','どうでしたか。','冷たいお茶です。','お便りが届きました。','漫才を始めましょう。']
    shared=['今日もよろしくお願いします。','一度止めます。','駅の改札です。','このまま続けます。','準備はいいですか。','録画中です。','また後ほど。','夏の花火です。','質問が来ています。','続きをどうぞ。']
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
        cut=next(a for key,a,b,ctx in grid[1:] if ctx[0]=="pau")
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
        # Keep the base suffix byte-identical for a phrase-local comparison.
        offset=16+132*cut
        packets.append(packets[2][:offset]+packets[0][offset:])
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
    print(json.dumps(dict(panel=panel,side=side,n=len(t),params=[[.065,0]]*4,
        groups=['base','unrelated','opening_only','opening_locked'],regions=['whole','suffix'],selected_before_join=np.sum(uses,0).tolist(),
        changed=np.sum(distinct,0).tolist(),delta=d.mean(0).round(7).tolist(),
        wins=(d<0).sum(0).tolist(),losses=(d>0).sum(0).tolist(),
        tail=d.max(0).round(7).tolist()),separators=(',',':')),flush=True)

if __name__=='__main__':
    run(*map(int,sys.argv[1:]))
