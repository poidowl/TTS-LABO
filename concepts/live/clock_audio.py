"""Paired offline trial. Same picks and 0.065 joins, only retiming varies."""
import json, sys, hashlib
import numpy as np
from clock_rule import fit, predict
from mora_clock import mx, boundaries, stretch, render
from unit_repeat import features, measure

LINES = [
    '朝の一曲をお届けしました。','今日のテーマは小さな発見です。','さて、先ほどの答えを見ていきます。',
    'そろそろ休憩にしましょうか。','こちらの選手に注目です。','一番速かったのは誰でしょう。',
    '拍手がまだ続いています。','今の気持ちを教えてください。','続きは次の放送でお会いしましょう。',
    'ちょっとここで振り返ってみます。','結果が出るまでお付き合いください。','ゲストのお二人をお呼びします。',
    'このあとは天気の話です。','あっという間に最後の一問です。','皆さん、準備はできていますか。',
    '昨日の記録を更新しました。','最初のヒントをお願いします。','気をつけてお帰りください。',
    'さっそく会場に聞いてみましょう。','お便りを一つ読んでみます。'
]

def load(side):
    cuts={}
    for p in range(13):
        for row in (mx.root/'research-cuts-v1'/f'{side}-{p:02d}.tsv').read_text().splitlines():
            i,a,b,k=map(int,row.split())
            if not a<k<b or (i,a) in cuts: raise ValueError('cuts')
            cuts[i,a]=(k-a,b-a)
    cases=(mx.pilot/'cases.txt').read_text().splitlines()
    if set(cases).intersection(LINES): raise ValueError('overlap')
    samples=[]
    bank={}
    for i,text in enumerate(cases):
        if sum(map(int,str(i)))%2!=side: continue
        row=json.loads((mx.root/f'maxi-v1-{side}'/f'{i:04d}.json').read_bytes())
        if row['hash']!=hashlib.sha256(text.encode()).hexdigest(): raise ValueError('source')
        for key,ctx,a,b,raw in row['units']:
            frames=np.frombuffer(bytes.fromhex(raw),'u1').reshape(-1,132)
            bank.setdefault(tuple(key),[]).append((ctx,i,a,b,frames))
            if (i,a) in cuts:
                k,n=cuts[i,a]
                if not key[0] or b-a!=n or n!=len(frames): raise ValueError('grid')
                samples.append((tuple(key),a,k,n))
    if not samples or len(samples)!=len(cuts): raise ValueError('coverage')
    return cuts,bank,fit(samples)

def trial(bank,line,cuts,model):
    chosen=[]
    base=render(bank,line,cuts,weight=10,continuity=5,split=False,log=chosen)
    truth=dict(boundaries(line))
    keys={a:key for key,a,b,_ in mx.grid(line)}
    arms=[mx.unpack(base).copy() for _ in range(3)]
    for a,b,(_,src,left,right,rows) in chosen:
        if a not in truth or (src,left) not in cuts: continue
        k,n=truth[a]
        j,m=cuts[src,left]
        if n!=b-a or m!=len(rows): raise ValueError('span')
        _,share,_,blend=predict(model,keys[a],n)
        for frames,t in zip(arms,(share,blend,k)):
            frames[a:a+t]=stretch(rows[:j],t)
            frames[a+t:b]=stretch(rows[j:],n-t)
    return [base]+[base[:16]+x.tobytes() for x in arms],sorted(truth)

def run(side,panel):
    if side not in (0,1) or panel!=39: raise ValueError('args')
    engine=mx.ak.Engine()
    args=load(side)
    diffs=[]
    changes=[]
    for text in LINES:
        q=engine.create_audio_query(text,69)
        line=mx.ak.rows(q.accent_phrases)
        scores,starts=trial(args[1],line,args[0],args[2])
        ref=features(mx.ak.audio(engine.synthesis(q,69)),24000)
        if not starts or not ref.any(): raise ValueError('reference')
        metrics=np.stack([measure(mx.play(s),ref,starts) for s in scores])
        pairs=[(1,0),(2,0),(3,0),(2,1)]
        diffs.append([metrics[i]-metrics[j] for i,j in pairs])
        changes.append([scores[i]!=scores[j] for i,j in pairs])
    d=np.array(diffs)
    if not np.isfinite(d).all(): raise ValueError('metrics')
    print(json.dumps(dict(side=side,panel=panel,n=len(d),params=[.065,5,10],
        comparisons=['share-whole','blend-whole','query-whole','blend-share'],
        changed=np.sum(changes,0).tolist(),delta=d.mean(0).tolist(),
        tail=np.sort(d,axis=0)[-2:].mean(0).tolist(),
        wins=(d < -1e-7).sum(0).tolist(),losses=(d > 1e-7).sum(0).tolist())))
if __name__=='__main__':
    run(*map(int,sys.argv[1:]))
