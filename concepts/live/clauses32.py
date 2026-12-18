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

def indices(m,n,protect):
    # Reserve up to 40 ms at the onset, leaving >= 4 frames on both sides.
    k=max(0,min(protect,min(m,n)-4))
    return np.r_[np.arange(k),k+((2*np.arange(n-k)+1)*(m-k))//(2*(n-k))]

def selective(m,n):
    # Preserve only skipped onset frames. Do not change expansions.
    plain=indices(m,n,0)
    k=min(4,n-4)
    if m>n and k>0 and np.any(plain[:k]!=np.arange(k)):
        return indices(m,n,k)
    return plain

def boundaries(line):
    # Use the same cumulative clock and rounding as maxi2.grid.
    t=9
    cuts={}
    for m in line:
        a=round(t*256/240)
        t+=round(m[3]*93.75)
        if m[1]:
            cuts[a]=round(t*256/240)-a
        t+=round(m[4]*93.75)
    return cuts

def split_indices(m,n,c,d):
    if 0<c<m and 0<d<n:
        return np.r_[indices(c,d,0),c+indices(m-c,n-d,0)]
    return indices(m,n,0)

def retimed(raw,n,advance):
    # Mirror the station's high phase advance on repeated clause frames.
    src=indices(len(raw),n,0)
    out=raw[src]
    if advance:
        copies=0
        for j in range(1,n):
            copies=copies+1 if src[j]==src[j-1] else 0
            if not copies: continue
            for peak in out[j,:96].reshape(24,4):
                q=int(peak[0])+256*int(peak[1])
                if q>=12000 and peak[2]:
                    peak[3]=(int(peak[3])+((q%400)*copies*256+200)//400)%256
    return out

def burst_cost(item, advance):
    # Penalize only duplicated high-band attacks, using source FS01 alone.
    # Relative power threshold of +6 dB over both neighboring frames.
    cost = item[0]
    for a,b,raw,_ in item[1]:
        if a not in advance or len(raw)>=b-a or len(raw)<3:
            continue
        idx=indices(len(raw),b-a,0)
        q=raw[:,:96].reshape(-1,24,4).astype(float)
        hi=q[:,:,0]+256*q[:,:,1]>=12000
        level=q[:,:,2]
        power=np.where(hi & (level>0),10**((level-210)/20),0).sum(1)
        peaks=(power[1:-1]>4*np.maximum(power[:-2],power[2:])) & (power[1:-1]>1e-6)
        repeats=np.bincount(idx,minlength=len(raw))[1:-1]-1
        cost+=1.6*int(repeats[peaks].sum())
    return cost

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
    drift_test = panel==14
    burst_test = panel==15
    if drift_test or burst_test: panel=13  # reuse identical bank and phase settings
    if panel not in (0,1,2,3,4,5,6,7,8,9,10,11,12,13): raise ValueError('panel')
    engine=mx.ak.Engine()
    lines=[
'はいどうも、こちらからお届けします。','ここで、今日の流れを振り返ります。',
'お題は、こちらです。','ボケはマック、準備はできましたか。',
'ボケはピーシー、早速いきましょう。','ただいま、確認しています。',
'今の答えは、どうでしょう。','次のお題は、何でしょうか。',
'視聴者さんから、質問が来ています。','それでは、まいりましょう。',
'続いて、次のお題にいきましょう。','今回は、ツッコミはピーシーです。',
'後半は、ツッコミはマックです。','さて、視聴者さんからのお題です。',
'皆さん、ありがとうございました。','今日は、どうでしたか。',
'このあと、結果を発表します。','次は、二人の答えを聞いてみましょう。',
'いよいよ、次のお題に進みます。','お待たせしました、集計しています。',
'こちらは、どうですか。','続きまして、お便りが届きました。',
'このあとは、漫才を始めましょう。','最後に、拍手でお迎えください。',
'お二人とも、よろしくお願いします。','皆さん、もう一度お願いします。',
'それでは、少しお待ちください。','今日は、最後までお付き合いください。',
'ここまでの得点を確認してから、発表します。','今夜も最後までお付き合いいただき、感謝します。',
'もう一回だけ、お聞きください。','ここで次のお題にいきましょう。']
    # Only the left clause is in the extra set.
    prompts=['はいどうも、今日はいい天気ですね。','ここで、ひとつ質問があります。','お題は、真冬の花火です。','ボケはマック、今日は絶好調ですね。','ボケはピーシー、調子はどうかな。',
             'ただいま、審査に入ります。','今の答えは、意外でしたね。','次のお題は、海の向こうです。','視聴者さんから、新しい提案です。','それでは、判定に移ります。']
    if panel == 1:
        # Only the ending is known. Keep every byte before it fixed.
        prompts=['三回目の挑戦です、準備はできましたか。','残り時間はわずかです、早速いきましょう。',
                 '投票が終わりました、結果を発表します。','新しいコーナーです、拍手でお迎えください。',
                 '音声を調整しています、少しお待ちください。','初めての対決です、よろしくお願いします。',
                 '決勝戦を振り返って、どうでしたか。','会場の皆さんに、質問が来ています。',
                 '次は特別企画です、最後までお付き合いください。','今のところ同点です、もう一度お願いします。']
    if panel == 2:
        # First case reproduces panel 1's attack regression. Score it separately.
        prompts=['投票が終わりました、結果を発表します。','審査員が戻りました、結果を発表します。',
                 '次は大喜利です、準備はできましたか。','時間がありません、早速いきましょう。',
                 '選手の入場です、拍手でお迎えください。','ただいま調整中です、少しお待ちください。',
                 '今日のゲストです、よろしくお願いします。','実際に試してみて、どうでしたか。',
                 'スタジオ宛てに、質問が来ています。','特別放送です、最後までお付き合いください。',
                 '今のところだけ、もう一度お願いします。']
    if panel == 3:
        prompts=['投票が終わりました、結果を発表します。','全員の点数が出ました、結果を発表します。',
                 '次は早口言葉です、準備はできましたか。','お題が届いたので、早速いきましょう。',
                 '本日の挑戦者です、拍手でお迎えください。','映像を切り替えます、少しお待ちください。',
                 'それでは審査員の皆さん、よろしくお願いします。','初めての司会は、どうでしたか。',
                 '番組の最後に、質問が来ています。','今日は決勝戦です、最後までお付き合いください。',
                 '最後の一言を、もう一度お願いします。']
    if panel==4:
        prompts=['投票が終わりました、結果を発表します。','二人の得点がそろいました、結果を発表します。',
                 'そろそろ開演です、準備はできましたか。','今夜のテーマが決まりました、早速いきましょう。',
                 '優勝者の登場です、拍手でお迎えください。','次の映像を準備しています、少しお待ちください。',
                 '初登場のお二人です、よろしくお願いします。','久しぶりの舞台は、どうでしたか。',
                 '昨日の放送について、質問が来ています。','生放送でお送りします、最後までお付き合いください。',
                 '答えの部分だけ、もう一度お願いします。']
    if panel in (5,6,7,8,9,10,11,12,13):
        assert len(lines)==32
        endings=['結果を発表します。','準備はできましたか。','早速いきましょう。','拍手でお迎えください。',
                 '少しお待ちください。','よろしくお願いします。','どうでしたか。','質問が来ています。',
                 '最後までお付き合いください。','もう一度お願いします。']
        lines.extend('それでは皆さん、'+end for end in endings)
        leads=['全ての票が集まりました','続いて最終問題です','残りはあと一問です','次のコンビです',
               'しばらく集計に時間がかかります','本日の解説者です','今夜の感想は','会場の後ろから',
               '今日は二本立てです','今の掛け声を']
        if panel in (6,7,8,9,10,11,12,13):
            leads=['お待ちかねの時間です','次は早押しです','制限時間は一分です','今夜の挑戦者です',
                   '得点を確認しています','本日の審査員です','初出演の感想は','お二人宛てに',
                   '今夜は特別編です','さっきの決めぜりふを']
        if panel==7:
            leads=['決勝の集計が終わりました','ここからは個人戦です','時計が動き出しました','舞台に登場です',
                   '映像を切り替えています','ゲストのお二人です','初めての司会は','配信をご覧の方から',
                   '今週は延長戦です','最後の一言を']
        prompts=['今の掛け声を、もう一度お願いします。' if panel in (6,7,8,9,10,11,12,13) else '投票が終わりました、結果を発表します。']+[a+'、'+b for a,b in zip(leads,endings)]
        if panel in (8,9,10,11,12,13):
            # Cross ten lead-ins with twenty endings. Hold out all test lead-ins.
            prefixes=['では','では皆さん','ここからは','さて皆さん方','時間です','次のコーナーです',
                      '続きまして皆さん','まもなくです','さあ皆さん','いよいよです']
            more=['集計を始めます。','次のお題です。','コメントを読みます。','どうぞお楽しみに。',
                  '時間になりました。','正解はこちらです。','お知らせがあります。','次に進みます。',
                  '感想を聞かせてください。','また明日お会いしましょう。']
            lines.extend(a+'、'+b for a in prefixes for b in endings+more)
            left=['お待たせしました皆さん','この勝負は','司会から','三組目の登場です','得票数を確認します',
                  '初参加のお二人です','今日の出来は','客席の皆さんから','今夜は生放送です','その一言を',
                  '投票を締め切りました','準決勝に移ります','配信を見ている方からの','次回も特別編です',
                  '時計を見てください','皆さんの答えが出ました','番組から大事な','ここまでが前半です',
                  '今日の放送について','今日はここまでです']
            prompts=prompts[:1]+[a+'、'+b for a,b in zip(left,endings+more)]
            assert len(set(lines))==242 and len(set(prompts))==21
            if panel==9:
                # Hold out fresh introductions and replay the prior regression separately.
                extra_leads=['はい','ここで皆さん','決まりました','このあとは皆さん','さて次は','続いてです',
                             'そろそろ','確認できました','次の出番です','声を合わせて']
                lines.extend(a+'、'+b for a in extra_leads for b in endings+more)
                fresh=['全ての審査が終わりました','次は決勝です','時間が押しています','本日のゲストです',
                       '機材を調整しています','初めての共演です','久々の舞台は','現地の皆さんから',
                       '今日は長丁場です','今のヒントを','解答を締め切りました','最終ラウンドです',
                       '皆さんから届いた','明日も生放送です','残りは五秒です','答えがそろいました',
                       'ここで大切な','一問目は終了です','今日の対決について','今回はここまでです']
                prompts=[prompts[10]]+[a+'、'+b for a,b in zip(fresh,endings+more)]
                assert len(set(lines))==442 and len(set(prompts))==21
            if panel in (10,11,12,13):
                # Same 200-row budget, spent on unseen endings rather than more lead-ins.
                novel=['判定をお願いします。','次の方どうぞ。','お時間です。','一度休憩します。',
                       '正解です。','拍手をお願いします。','どちらでしょうか。','発表まであと少しです。',
                       'まだまだ続きます。','もう一回お願いします。','投票をお願いします。','後半戦です。',
                       '一通ご紹介します。','お見逃しなく。','ここで終了です。','映像をご覧ください。',
                       'お便りを募集します。','次は決勝です。','いかがでしたか。','また来週お会いしましょう。']
                left=['審査員の皆さん','続いては','残念ながら','番組の途中ですが','今の答えは',
                      '挑戦者に','勝ったのは','皆さん','今日の対決は','さっきの説明を',
                      '画面のボタンから','休憩が終わって','届いた質問を','明日の放送も','本日の審査は',
                      '正解の前に','次回に向けて','予選が終わり','最後の演技は','それじゃあ皆さん']
                replay=prompts[10]
                lines.extend(a+'、'+b for a in prefixes for b in novel)
                prompts=[replay]+[a+'、'+b for a,b in zip(left,novel)]
                assert len(set(lines))==442 and len(set(prompts))==21
                assert not set(novel)&{x.split('、')[-1] for x in lines[:242]}
                if panel==11:
                    # Same ending inventory on both arms, one vs ten contexts each.
                    fresh=['お二人の演技について','準備が整いました','残念ですがここで','この辺りで',
                           '皆さんお見事です','両チームに','優勝するのは','集計の','今夜の特集は','その声で',
                           '手元の端末から','ここからいよいよ','今週のお便りを','明日の特集も','予選の受付は',
                           'もう一度こちらの','来月の企画に向けて','準決勝も終わり','本番を終えて','それではまた']
                    prompts=[replay]+[a+'、'+b for a,b in zip(fresh,novel)]
                    assert len(set(prompts))==21
            if panel in (12,13):
                # One take per new ending, with disjoint evaluation leads.
                del lines[242:]
                endings12=['採点に移ります。','お答えください。','もう少しです。','次が最後です。',
                           'お疲れさまでした。','ご覧いただきましょう。','どなたでしょうか。','締め切ります。',
                           'よろしくお願いいたします。','お聞かせください。','挑戦してみましょう。','本番です。',
                           'ありがとうございます。','順番を決めます。','ご注目ください。','交代します。',
                           '気になりますね。','正解を見てみましょう。','楽しみですね。','またお会いしましょう。']
                leads12=['ここから審査員の','合図に合わせて','集計が終わるまで','全部で五問ありますが',
                         '長い時間の収録','準備が整いましたので','最後のゲストは','投票をここで',
                         '解説の皆さん','率直なご意見を','今度は二人で','ここから先は',
                         'たくさんのお便り','くじ引きで','画面の右下に','次の二人と',
                         '途中の順位も','答えが分かれましたが','来週の対決も','明日のこの時間に']
                assert not set(endings12)&{x.split('、')[-1] for x in lines}
                lines.extend('では、'+b for b in endings12)
                prompts=[replay]+[a+'、'+b for a,b in zip(leads12,endings12)]
                assert len(set(lines))==262 and len(set(prompts))==21
                if panel==13:
                    # Keep the prior regression outside the fresh means.
                    lines.extend(a+'、'+b for a in prefixes[1:] for b in endings12)
                    fresh13=['全員の回答が出ましたので','ベルが鳴ったら','ゴールまであと','次の勝負で',
                             'お二人とも今日は','先ほどの場面を','本日のゲストは','応募の受付を',
                             '今夜もどうぞ','皆さんの予想を','例題から','いよいよここからが',
                             '応援のメッセージ','くじを引いて','画面の左側に','司会を二人で',
                             '現在の得点も','それでは皆さんで','次の企画も','次回の放送で']
                    prompts=[prompts[17]]+[a+'、'+b for a,b in zip(fresh13,endings12)]
                    assert len(set(lines))==442 and len(set(prompts))==21
    if drift_test or burst_test:
        leads14=['審査員がそろいましたので','十秒以内に','終了まで','次の対決で',
                 '長時間のご出演','まずはこちらを','次に登場するのは','ここで投票を',
                 '明日の放送も','最後にひとこと','明日は二人で','いよいよ明日が',
                 '温かい拍手を','じゃんけんで','中央の数字に','ここで担当を',
                 '次の対戦相手も','では早速みんなで','明日の企画も','またこの番組で']
        prompts=[prompts[4]]+[a+'、'+b for a,b in zip(leads14,endings12)]
        assert len(set(prompts))==21
    if burst_test:
        # Recheck the prior worst onset separately from fresh sentences.
        leads15=['これで全員そろったので','合図のあとに','結果発表まであと','今夜の挑戦は',
                 '朝からずっと','さっきの回答を','次の挑戦者は','ここで受付を',
                 '本日の解説も','選んだ理由を','次は三人で','さてここからが',
                 'たくさんのご参加','まず抽選で','青いランプに','進行役をここで',
                 '次のテーマも','二人の答えが出たので','週末の配信も','次の放送で']
        prompts=[prompts[7]]+[a+'、'+b for a,b in zip(leads15,endings12)]
        assert len(set(prompts))==21
    if set(prompts)&set(cases+lines):raise ValueError('overlap')
    extra={}
    cuts={}
    for i,text in enumerate(lines):
        q=engine.create_audio_query(text,69)
        if panel==4: cuts[i]=boundaries(mx.ak.rows(q.accent_phrases))
        mx.learn(extra,mx.ak.rows(q.accent_phrases),mx.ak.audio(engine.synthesis(q,69)),i)
    rank=mx.rank
    cons={id(u) for key in bank if key[0] for u in bank[key]}
    mx.rank=lambda u,t,n: rank(u,t,n)+(.48*abs(u[3]-u[2]-n) if id(u) in cons else 0)
    def repeat_count(option,advance):
        # Only count copies in consonant-bearing units, not pure vowels.
        return sum(max(0,b-a-len(raw)) for a,b,raw,_ in option[1] if a in advance)
    def run_one(text):
        q=engine.create_audio_query(text,69)
        line=mx.ak.rows(q.accent_phrases)
        dest=boundaries(line) if panel==4 else {}
        grid=list(mx.grid(line))
        start=next(i for i,row in enumerate(grid) if i and row[3][0]=='pau')
        cut=grid[start][1]
        trace=[]
        data,hits,total=mx.compile_line(bank,line,trace,continuity=5,pitch_weight=10)
        base,_=joins.optimize(data,bank,line,trace,.065,0)
        frames=mx.unpack(base).copy()
        target=grid[start:] if panel else grid[:start]
        options=[]
        for u in extra.get(target[0][0],[]):
            pos=u[2]
            seq=[]
            cost=0
            for key,a,b,ctx in target:
                v=next((x for x in extra.get(key,[]) if x[1]==u[1] and x[2]==pos),None)
                if v is None or tuple(v[0][:2])!=ctx[:2]:break
                if tuple(v[0][3:])!=ctx[3:] or abs(v[0][2]-ctx[2])>.18 or abs(v[3]-v[2]-b+a)>3:break
                cost+=rank(v,ctx,b-a)+(.48*abs(v[3]-v[2]-b+a) if key[0] else 0)
                pos=v[3]
                seq.append((a,b,v[-1],cuts.get(v[1],{}).get(v[2],0)))
            if len(seq)==len(target) and len(target)>=3:options.append((cost,seq,u[1]))
        advance={a for key,a,b,ctx in target if panel in (6,7,8,9,10,11,12,13) and key[0]}
        guarded=frames.copy()
        if panel in (5,6,7,8,9,10,11,12,13) and options:
            # Penalize mean source onset drift in 10 ms frames before retiming.
            def onset_cost(item):
                drift=0
                gaps=[]
                for a,b,raw,_ in item[1]:
                    if a in advance:
                        gaps.append(abs(drift))
                    drift+=len(raw)-(b-a)
                return item[0]+sum(gaps)/max(1,len(gaps))
            selected=min(options,key=onset_cost) if drift_test else min(options,key=lambda item:(repeat_count(item,advance),item[0]) if panel==7 else item[0])
            if burst_test:
                selected=min(options,key=lambda item:burst_cost(item,advance))
            for a,b,raw,c in selected[1]:
                guarded[a:b]=retimed(raw,b-a,a in advance)
            if not (drift_test or burst_test) and panel!=7: options=[entry for entry in options if entry[2]<(262 if panel in (11,13) else 242 if panel in (9,10,11,12,13) else 42 if panel==8 else 32)]
        if options:
            for a,b,raw,c in min(options,key=lambda item:item[0])[1]:
                frames[a:b]=retimed(raw,b-a,a in advance)
                if panel==4:
                    guarded[a:b]=raw[split_indices(len(raw),b-a,c,dest.get(a,0))]
                elif panel in (2,3):
                    key=next(key for key,left,right,_ in target if left==a and right==b)
                    if panel==3 and key[0]:
                        guarded[a:b]=raw[selective(len(raw),b-a)]
                    else:
                        guarded[a:b]=raw[indices(len(raw),b-a,4 if panel==2 and key[0] else 0)]
        new=base[:16]+frames.tobytes()
        fixed=slice(None,16+132*cut) if panel else slice(16+132*cut,None)
        assert new[fixed]==base[fixed]
        ref=features(mx.ak.audio(engine.synthesis(q,69)),24000)
        starts=[a for key,a,b,c in (target if panel else grid) if key[0]]
        if panel in (2,3,4,5,6,7,8,9,10,11,12,13):
            trial=base[:16]+guarded.tobytes()
            assert trial[fixed]==new[fixed]
            return measure(mx.play(trial),ref,starts)-measure(mx.play(new),ref,starts),trial!=new
        return measure(mx.play(new),ref,starts)-measure(mx.play(base),ref,starts),new!=base
    values,changed=zip(*(run_one(t) for t in prompts))
    d=np.stack(values)
    if not np.isfinite(d).all():raise ValueError('invalid')
    replay={}
    if panel in (2,3,4,5,6,7,8,9,10,11,12,13):
        replay=dict(replay_delta=d[0].round(7).tolist(),replay_changed=changed[0])
        d,changed=d[1:],changed[1:]
    if panel in (3,4,5,6,7,8,9,10,11,12,13):
        affected=d[np.asarray(changed,dtype=bool)]
        replay['changed_mean']=affected.mean(0).round(7).tolist() if len(affected) else None
        replay['mode']='burst_copy' if burst_test else 'onset_drift' if drift_test else 'depth_recheck' if panel==13 else 'first_example' if panel==12 else 'one_vs_ten' if panel==11 else 'breadth_442' if panel==10 else 'depth_442' if panel==9 else 'bulk_context' if panel==8 else 'min_copies' if panel==7 else 'extra_context_phase' if panel in (6,7,8,9,10,11,12,13) else 'extra_context' if panel in (5,6,7,8,9,10,11,12,13) else 'split_cv' if panel==4 else 'skip_only'
    if panel in (8,9,10,11,12,13):
        replay['half_changed' if panel in (9,10,11,12,13) else 'known_new_changed']=[sum(changed[:10]),sum(changed[10:])]
        replay['worst_tenth']=np.sort(d,axis=0)[-2:].mean(0).round(7).tolist()
    print(json.dumps(dict(**replay,panel=15 if burst_test else 14 if drift_test else panel,side=side,n=len(d),params=[[.065,.8,442,0],[.065,.8,442,1.6]] if burst_test else [[.065,.8,442,0],[.065,.8,442,1]] if drift_test else [[.065,.8,242],[.065,.8,262]] if panel==12 else [[.065,.8,262],[.065,.8,442]] if panel in (11,13) else [[.065,.8,242],[.065,.8,442]] if panel in (9,10,11,12,13) else [[.065,.8,42],[.065,.8,242]] if panel==8 else [[.065,.8,42,0],[.065,.8,42,1]] if panel==7 else [[.065,.8,32],[.065,.8,42]] if panel in (5,6,7,8,9,10,11,12,13) else [[.065,.8,32,0],[.065,.8,32,1]] if panel==4 else [[.065,.8,32,0],[.065,.8,32,4]] if panel in (2,3) else [[.065,.8,0],[.065,.8,32]],
        worst_index=d.argmax(0).tolist(),changed=[sum(changed)],delta=[d.mean(0).round(7).tolist()],wins=[(d<-1e-7).sum(0).tolist()],
        losses=[(d>1e-7).sum(0).tolist()],tail=[d.max(0).round(7).tolist()]),separators=(',',':')),flush=True)
if __name__=='__main__':run(*map(int,sys.argv[1:]))
