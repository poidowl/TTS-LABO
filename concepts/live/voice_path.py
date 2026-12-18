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

def run(side,first=2,stop=12,*,live=False):
    if side not in (0,1) or not 2<=first<stop<=12: raise ValueError('args')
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
    # Re-run the entire path search before adjacent spans become locked.
    # The first pair is the station control. All paths use the same guide.
    params=[(5,10),(1,10),(5,28),(1,28),(10,6),(0,40)]
    if live:
        # Hold selection fixed, vary join penalty and context cost.
        params=[(.035,0),(.035,.25),(.035,1),(.15,0),(0,0)]
        intros=['さて、','ここで、','さっそく、','では、','お待たせしました。']
        endings=['お二人の答えを聞いてみましょう。','次のラウンドに進みます。','どちらが面白かったですか。','本日の結果をお伝えします。','最後にもう一度、拍手をお願いします。','ここまでの流れを振り返ってみましょう。','皆さん、準備はいいですか。','画面の右下にご注目ください。']
        lines=[a+b for a in intros for b in endings]
        assert not set(lines).intersection(cases)
        cases=[v for i,v in enumerate(lines) if (i//8+i%8)%2==side]
        if live=='check':
            params=[(.15,0),(.08,0),(.065,0),(.10,0)]
            intros=['それでは、','続きまして、','いよいよ、','その前に、','もう一度、','今度は、']
            endings=['お二人に同じ質問をします。','最初のお題に戻ります。','今日の見どころをご紹介します。','皆さんのご意見を聞かせてください。','制限時間を確認しましょう。','結果を発表してもらいましょう。','今の答えを一緒に確かめてみます。','次の対決に向けて意気込みを伺います。']
            intros=['まずは、','それでは皆さん、','いったん、','さてここからは、','いよいよ最後です。','お待たせしました、','あと少しです。','時間になりました。']
            endings=['二人の答えを比べてみましょう。','新しいテーマでお話しします。','準備は整いましたか。','結果を画面に出してください。','どちらの意見に賛成ですか。','このまま次の話に進みます。','もう一度だけ聞かせてもらえますか。','ここで短い休憩をはさみます。','最後の問題を読み上げます。','面白かったところを振り返ります。','答えがそろうまで少しお待ちください。','皆さんも一緒に考えてみてください。']
            cases=[a+b for a in intros for b in endings]
            if set(cases).intersection((mx.pilot/'cases.txt').read_text().splitlines()):raise ValueError('overlap')
    def compare(i):
        query=engine.create_audio_query(cases[i],69)
        line=mx.ak.rows(query.accent_phrases)
        starts=[a for key,a,b,c in mx.grid(line) if key[0]]
        packets=[]
        template=None
        for cost,pitch in params:
            trace=[]
            data,hits,total=mx.compile_line(bank,line,trace,continuity=5 if live else cost,
                                            pitch_weight=10 if live else pitch,template=template)
            if not hits: raise ValueError('empty')
            # Coverage is path-independent. Keep pilot gaps and header identical.
            if template is None: template=data
            settings=(cost,pitch) if live else () # replacement penalty, context cost
            packets.append(joins.optimize(data,bank,line,trace,*settings)[0])
        ref=features(mx.ak.audio(engine.synthesis(query,69)),24000)
        scores={p:measure(mx.play(p),ref,starts) for p in set(packets)}
        return np.stack([scores[p] for p in packets]),np.array([p!=packets[0] for p in packets])

    if live:
        values,distinct=zip(*(compare(i) for i in range(len(cases))))
        t=np.stack(values)
        if not np.isfinite(t).all():raise ValueError('invalid')
        d=t[:,1:]-t[:,:1]
        if live=='check':
            print(json.dumps(dict(side=side,n=len(t),params=params,changed=np.sum(distinct,0)[1:].tolist(),
                delta=d.mean(0).round(7).tolist(),wins=(d<0).sum(0).tolist(),losses=(d>0).sum(0).tolist(),
                worst=d.argmax(0).tolist(),peak=d.max(0).round(5).tolist()),separators=(',',':')),flush=True)
            from join_bootstrap import run_gpu,run_metal
            try:(run_gpu if side else run_metal)(d)
            except Exception as err:
                print('GPU unavailable',type(err).__name__,str(err)[:80])
                n=len(d)
                w=np.random.default_rng(10293).multinomial(n,np.full(n,1/n),size=100000)
                means=(w@d.reshape(n,-1)/n).reshape(-1,*d.shape[1:])
                print(json.dumps(dict(cpu=len(means),negative=(means<0).mean(0).round(3).tolist(),
                    all_negative=(means<0).all(2).mean(0).round(3).tolist())))
            return
        print(json.dumps(dict(side=side,n=len(t),params=params,changed=np.sum(distinct,0)[1:].tolist(),
            delta=d.mean(0).round(6).tolist(),wins=(d<0).sum(0).tolist(),losses=(d>0).sum(0).tolist())))
        return
    # Search accumulates across panels. Holdout never participates in selection.
    train=[]
    tests=[]
    paths=[]
    changed=[]
    for epoch in range(first,stop):
        batch=held[epoch*40:(epoch+1)*40]
        if len(batch)!=40: raise ValueError('panel')
        train.extend(compare(i)[0] for i in batch[:24])
        avg=np.mean(train,axis=0)
        winner=int((avg/np.maximum(avg[0],1e-9)).mean(1).argmin())
        paths.append(winner)
        for i in batch[24:]:
            values,distinct=compare(i)
            tests.append(np.vstack([values,values[winner]]))
            changed.append(np.append(distinct,distinct[winner]))
        t=np.stack(tests)
        if not np.isfinite(t).all(): raise ValueError('invalid')
        d=t[:,1:]-t[:,:1]
        # Rows correspond to params[1:] then the adaptive choice.
        summary=dict(side=side,first=first,through=epoch,train=len(train),hold=len(t),
            params=params,path=paths,distinct=np.sum(changed,axis=0)[1:].tolist(),
            base=t[:,0].mean(0).round(6).tolist(),
            delta=d.mean(0).round(7).tolist(),wins=(d<0).sum(0).tolist(),
            losses=(d>0).sum(0).tolist(),worst=d.max(0).round(6).tolist())
        print(json.dumps(summary,separators=(',',':')),flush=True)

if __name__=='__main__':
    if len(sys.argv)==3 and sys.argv[2] in ('live','check'):run(int(sys.argv[1]),live=sys.argv[2])
    else:run(*map(int,sys.argv[1:]))
