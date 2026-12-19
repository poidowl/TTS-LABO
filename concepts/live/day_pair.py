"""Matched compiler replay, fixed pilot decoder. Not captured broadcast audio."""
import sys,json
import maxi2 as mx
import numpy as np
from vowel_core import load,features,measure,core,boundaries,joins

TEXTS="""朝の光が差し込んできました。
今朝はどんな一日になるでしょう。
お手元の資料を開いてください。
次は商店街からのお知らせです。
正面の時計が動き始めました。
三番目の答えを見てみます。
赤い車が通り過ぎましたね。
それでは最初の映像です。
お待ちの間に一曲どうぞ。
川沿いの道を歩いています。
会場から声が届きました。
投票の結果が出たようです。
いよいよ最後の一問です。
小さな違いを見つけましたか。
今のところ同じ点数です。
次は机の下を見てください。
お話の続きをお願いします。
今日は少し早く終わります。
もうすぐ夕方の放送です。
来週もここでお会いしましょう。""".splitlines()

def replay(bank,line,old, *, min_phase_q=12000):
    trace=[]
    base=mx.compile_line(bank,line,trace)[0]
    if old:
        return joins.optimize(base,bank,line,trace,.15,0)[0]
    frames=mx.unpack(base).copy()
    cuts=dict(boundaries(line))
    chain=[]
    def rank(u,ctx,n):
        return oldrank(u,ctx,n)+(.48*abs(len(u[-1])-n) if id(u) in cons else 0.)
    oldrank=mx.rank
    cons={id(u) for (c,_),pool in bank.items() if c for u in pool}
    for key,a,b,ctx in mx.grid(line):
        if not bank.get(key) or b<=a or b>len(frames): continue
        prev=chain[-1][4] if chain and chain[-1][2]==a else []
        def edge(v,u):
            if v[1]==u[1] and v[3]==u[2]: return 0.
            pk,_,_,pc,_=chain[-1]
            x,y,h,k=v[0][2],u[0][2],pc[2],ctx[2]
            if min(x,y,h,k)<=0: return 5.
            err=abs(y-x-(k-h))
            return 5.+(25*err if not pk[0] or not key[0] else 12*max(0,err-.1))
        choices=[]
        for u in sorted(bank[key],key=lambda u:rank(u,ctx,b-a))[:24]:
            val,i=min(((cost+edge(v,u),i) for i,(cost,v,_) in enumerate(prev)),default=(0,None))
            choices.append((val+rank(u,ctx,b-a),u,i))
        chain.append((key,a,b,ctx,choices))
    trace=[]
    back=None
    for key,a,b,ctx,pool in reversed(chain):
        if back is None: back=min(range(len(pool)),key=lambda i:pool[i][0])
        _,u,back=pool[back]
        trace.append(dict(output=[a,b],source=u[1],frames=u[2:4]))
        frames[a:b]=u[-1][((2*np.arange(b-a)+1)*len(u[-1]))//(2*(b-a))]
    chosen=[]
    mx.rank=rank
    try:
        joins.optimize(base[:16]+frames.tobytes(),bank,line,trace,.065,0,selected=chosen)
    finally:
        mx.rank=oldrank
    for a,b,u in chosen:
        rows=u[-1]
        n,m=b-a,len(rows)
        idx=((2*np.arange(n)+1)*m)//(2*n)
        k=cuts.get(a,(0,))[0]
        if n==m+1 and 0<k<m:
            idx[:k]=np.arange(k)
            idx[k:]=k+((2*np.arange(n-k)+1)*(m-k))//(2*(n-k))
        frames[a:b]=rows[idx]
        if id(u) not in cons: continue
        copies=0
        for j in range(1,n):
            copies=copies+1 if idx[j]==idx[j-1] else 0
            if copies:
                for p in frames[a+j,:96].reshape(-1,4):
                    q=int(p[0])+256*int(p[1])
                    if q>=min_phase_q and p[2]: p[3]=(int(p[3])+((q%400)*copies*256+200)//400)%256
    return base[:16]+frames.tobytes()

def main(side,panel):
    assert side in (0,1) and panel==52
    assert not set(TEXTS).intersection((mx.pilot/'cases.txt').read_text().splitlines())
    engine=mx.ak.Engine()
    cuts,bank,_=load(side)

    scores=[]
    changes=[]
    for text in TEXTS:
        q=engine.create_audio_query(text,69)
        line=mx.ak.rows(q.accent_phrases)
        paths=[replay(bank,line,old) for old in (True,False)]
        changes.append(paths[0]!=paths[1])
        ref=features(mx.ak.audio(engine.synthesis(q,69)),24000)
        starts=dict(boundaries(line))
        mask=np.zeros(len(ref),bool)
        for (c,v),a,b,_ in mx.grid(line):
            if v not in ('a','i','u','e','o') or (c and a not in starts): continue
            a+=starts.get(a,(0,))[0]
            if b-a>=3: mask[a+1:b-1]=True
        mask &= np.linalg.norm(ref,axis=1)>.1
        if not mask.any(): raise ValueError('empty')
        row=[]
        for path in paths:
            x=mx.play(path)
            row.append(np.r_[measure(x,ref,starts),core(features(x,48000),ref,mask)])
        scores.append(row)
    s=np.array(scores)
    d=s[:,1]-s[:,0]
    if not np.isfinite(s).all(): raise ValueError('invalid')
    print(json.dumps(dict(side=side,panel=panel,n=len(s),params=[.15,.065,5,10],
        metrics=['shape','motion','attack','core10','core50','core90'],
        changed=sum(changes),baseline=s[:,0].mean(0).tolist(),delta=d.mean(0).tolist(),
        tail=np.sort(d,axis=0)[-2:].mean(0).tolist(),wins=(d<-1e-7).sum(0).tolist(),
        losses=(d>1e-7).sum(0).tolist())))
if __name__=='__main__': main(*map(int,sys.argv[1:]))

