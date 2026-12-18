"""Test a shared consonant fraction on unseen styles AND unseen sentences.
At prediction time only the held-out mora's phones and total duration are known.
No audio, names, fitted tables or source timings are exported.
"""
import maxi2 as mx
import sys,json
from maxi2 import np
from mora_clock import boundaries
from unit_repeat import features,measure

LINES=[
 '最初の質問を聞いてください。','会場から拍手が届きました。','今夜の勝負が決まりました。','次はどちらの席にしましょうか。',
 'こちらで得点を確認します。','最後の一枚をめくってください。','素敵な企画が始まりますよ。','二人の言葉を聞いてみましょう。',
 '続いて本日の結果です。','ここで一度時計を止めます。','さっきの写真を見てください。','もう少しだけお待ちくださいね。',
 '今日の記録を振り返ります。','お客様に質問があります。','こちらの箱から選んでください。','拍手で二人を迎えましょう。']

def units(line):
    cuts=dict(boundaries(line))
    return [(key,a,*cuts[a]) for key,a,b,_ in mx.grid(line) if a in cuts]

def learn(rows):
    groups={}
    for key,a,k,n in rows:
        for group in ((),key[:1],key):
            groups.setdefault(group,[]).append(k/n)
    return {key:np.median(values) for key,values in groups.items()}

def run(engine,side):
    data=[]
    for text in LINES[8*side:8*side+8]:
        batch=[]
        for style in range(69,74):
            q=engine.create_audio_query(text,style)
            line=mx.ak.rows(q.accent_phrases)
            wav=mx.ak.audio(engine.synthesis(q,style))
            if not np.isfinite(wav).all() or np.std(wav)<1e-6:raise ValueError('audio')
            batch.append((units(line),wav))
        data.append(batch)
    results=[]
    for s in range(5):
        err=[]; count=0; acoustic=[]
        for i,batch in enumerate(data):
            model=learn(row for j,other in enumerate(data) if i!=j
                        for t,(rows,_) in enumerate(other) if s!=t for row in rows)
            test,wav=batch[s]
            base=mx.encode(wav)
            ref=features(wav,24000)
            preds=[]
            for key,a,k,n in test:
                group=key if key in model else key[:1] if key[:1] in model else ()
                count+=group!=()
                pair=[int(np.clip(round(n*model[g]),1,n-1)) for g in ((),group)]
                err.append(np.abs(np.array(pair)-k))
                preds.append((a,k,n,*pair))
            # Resample the same reference FS01 under both predictions. This
            # isolates timing damage; it is not an independent TTS synthesis.
            scores=[]
            for arm in (3,4):
                frames=mx.unpack(base).copy()
                for row in preds:
                    a,k,n=row[:3]; j=row[arm]
                    if a+n>len(frames):raise ValueError('alignment')
                    idx=np.r_[(2*np.arange(j)+1)*k//(2*j),k+(2*np.arange(n-j)+1)*(n-k)//(2*(n-j))]
                    frames[a:a+n]=frames[a+idx]
                y=mx.play(base[:16]+frames.tobytes())
                scores.append(measure(y,ref,[r[0] for r in preds]))
            acoustic.append(scores[1]-scores[0])
        e=np.array(err)
        results.append([len(e),int(count),*e.sum(0).tolist(),*np.mean(acoustic,0).round(6).tolist()])
    print(json.dumps(dict(side=side,n=40,panel=23,rows=results)),flush=True)

if __name__=='__main__':
    side,panel=map(int,sys.argv[1:])
    if side not in (0,1) or panel!=23:raise ValueError('args')
    run(mx.ak.Engine(),side)
