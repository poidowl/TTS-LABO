"""Offline check of G03's onset assumption against query-aligned speech."""
import maxi2 as mx
from maxi2 import np
import json,sys
from G03 import dimension

def bands(x,rate):
    w=rate//100
    x=x[:len(x)//w*w].reshape(-1,w)
    p=abs(np.fft.rfft(x*np.hanning(w)))[:,:120]**2
    z=np.sqrt(p.reshape(len(x),12,10).sum(2))
    return z/np.maximum(np.linalg.norm(z,axis=1,keepdims=True),1e-10),p.sum(1)

def audit(x,line,offset=0,detail=False):
    z,p=bands(x,24000)
    # Compare first 2 vs next 4 frames. G03 has no physical frequency
    # scale. Test two different high-band definitions, excluding silence.
    t=9
    counts={}
    for i,m in enumerate(line):
        a=round(t*256/240)+offset
        c=round(m[3]*93.75)
        t+=c+round(m[4]*93.75)
        if not m[1] or a<0 or a+6>min(len(z),round(t*256/240)+offset):continue
        key='stop' if m[1] in ('k','t','p') else 'fric' if m[1] in ('s','sh','h','f') else 'other'
        if detail:key=(key,i)
        r=counts.setdefault(key,np.zeros(4,int))
        if p[a:a+6].min()<p.max()*1e-6:
            r[3]+=1
            continue
        hi=(z[a:a+6]**2).cumsum(1)
        r[:3]+=[1,*list(hi[:2,[2,5]].mean(0)>=hi[2:,[2,5]].mean(0))]
    return counts

def stable(x,line):
    tests=[audit(x,line,j,True) for j in (-1,0,1)]
    out=np.zeros((3,3),int)
    for key in tests[1]:
        if not all(key in d and d[key][0] for d in tests):continue
        vals=np.stack([d[key][1:3] for d in tests])
        out[['stop','fric','other'].index(key[0])]+=[1,int(vals.all()),int(not vals.any())]
    return out

import joins
from unit_repeat import measure,features
import hashlib

def edge(left,right):
    # Six frames on each side, no padding of short moras.
    if min(len(left[0]),len(right[0]))<6:return 0.
    a=np.array([[joins.shape(f) for f in s[-6:]] for s in left])
    b=np.array([[joins.shape(f) for f in s[:6]] for s in right])
    z=np.concatenate(np.broadcast_arrays(a[:,None,-3:],b[None,:,:3]),axis=2)
    return .05*abs(dimension(z)-.5*(dimension(a)[:,None]+dimension(b)[None,:]))

def change(z,at):
    return dimension(z[at-3:at+3])-dimension(z[at-6:at])

def compare(bank,line,wav):
    tr=[]
    data=mx.compile_line(bank,line,tr)[0]
    scores=[joins.optimize(data,bank,line,tr,.065,0,edge_cost=e)[0] for e in (None,edge)]
    if scores[0]==scores[1]:return np.zeros(4),0
    starts=[a for k,a,b,c in mx.grid(line) if k[0]]
    ref=features(wav,24000)
    y=bands(wav,24000)[0]
    vals=[]
    for score in scores:
        audio=mx.play(score)
        z=bands(audio,48000)[0]
        err=[abs(change(z,i)-change(y,i)) for i in starts if 6<=i<=min(len(z),len(y))-3]
        if not err:raise ValueError('no attacks')
        vals.append(np.r_[measure(audio,ref,starts),np.mean(err)])
    return vals[1]-vals[0],1

LINES=['受付はまもなく終了します。','次の挑戦者が到着しました。','素敵な質問が届いています。','今夜の主役をお呼びしましょう。',
       'こちらの札を上げてください。','先ほどの得点を訂正します。','拍手がまだ続いています。','残りの時間で答えを決めてください。',
       '新しい記録が出たようです。','ここからは司会も参加します。','このあと決勝の組み合わせを発表します。','最初のお題をもう一度読みます。',
       '結果を聞く前にひとことどうぞ。','次は写真を使ったクイズです。','会場の声を聞いてみましょう。','今日はここで一区切りです。',
       '驚きの展開になりました。','それでは一斉にお答えください。','最後にお知らせが二つあります。','明日も同じ時間にお会いしましょう。']

def load_bank(side,lines):
    cases=(mx.pilot/'cases.txt').read_text().splitlines()
    if set(cases).intersection(lines) or len(set(cases))!=1000:raise ValueError('holdout')
    bank={}
    for i,text in enumerate(cases):
        if sum(map(int,str(i)))%2!=side:continue
        row=json.loads((mx.root/f'maxi-v1-{side}'/f'{i:04d}.json').read_bytes())
        if row['hash']!=hashlib.sha256(text.encode()).hexdigest():raise ValueError('shard')
        for key,ctx,a,b,raw in row['units']:
            bank.setdefault(tuple(key),[]).append((ctx,i,a,b,np.frombuffer(bytes.fromhex(raw),'u1').reshape(-1,132)))
    return bank

def run(side,panel):
    if panel!=20 or side not in (0,1):raise ValueError('args')
    bank=load_bank(side,LINES)
    engine=mx.ak.Engine()
    rows=[]
    counts=np.zeros((3,3),int)
    changed=0
    for text in LINES:
        q=engine.create_audio_query(text,69)
        line=mx.ak.rows(q.accent_phrases)
        wav=mx.ak.audio(engine.synthesis(q,69))
        counts+=stable(wav,line)
        d,c=compare(bank,line,wav)
        rows.append(d)
        changed+=c
    d=np.stack(rows)
    if not np.isfinite(d).all():raise ValueError('invalid')
    print(json.dumps(dict(side=side,panel=panel,n=len(d),params=[[.065,0],[.065,.05]],
        stable=counts.tolist(),changed=changed,delta=d.mean(0).tolist(),
        worst_tenth=np.sort(d,axis=0)[-2:].mean(0).tolist(),
        wins=(d < -1e-7).sum(0).tolist(),losses=(d > 1e-7).sum(0).tolist(),
        conflict=int(((d[:,3]<-1e-6)&(d[:,2]>1e-6)).sum()))))

if __name__=='__main__':run(*map(int,sys.argv[1:]))
