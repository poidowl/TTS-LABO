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

NEW_LINES = [
    '今朝の空模様を見てみましょう。','続いて届いた質問はこちらです。','本日の司会を務めます。',
    '準備が整ったようですね。','会場の声を少し聞いてみましょう。','最初に正解した方に拍手です。',
    'それでは次の対戦に移ります。','さっきの場面をもう一度どうぞ。','小さな箱を開けてみます。',
    '今日は少し早めに始めました。','放送の途中でお知らせがあります。','残り十秒を切りました。',
    'ここまでの順位を見てみます。','気になる答えはこのあとです。','最後まで諦めないでください。',
    '今週も楽しい時間でしたね。','素晴らしい演奏をありがとうございました。','次回の予定を確認しましょう。',
    '明日の朝もお楽しみに。','それでは皆さん、また来週です。'
]

TEST41 = [
    'お昼の放送が始まりました。','先週の優勝者にお話を伺います。','最初の曲は何にしましょう。',
    'もう一度だけ見てみましょうか。','続いて会場の皆さんに質問です。','今夜もたくさんのお便りが届きました。',
    'ここで一旦席を替えます。','どちらが先に気づくでしょうか。','予定より少し早く終わりました。',
    '次は特別な賞の発表です。','大きな声でお答えください。','それでは時計を止めてください。',
    '勝負の決め手は最後の一言でした。','先ほどの映像を振り返ります。','今朝はとても静かですね。',
    'こちらの写真にご注目ください。','次回のゲストが決まりました。','今日はこれでおしまいです。',
    '皆さんまた明日お会いしましょう。','ここからは私がお伝えします。'
]

TEST42 = [
    'おはようございます、今朝も始まりました。','今週はどんな話が飛び出すでしょうか。','中継先の様子を見てみます。',
    '一つ目の箱を開けてみましょう。','こちらはさっき届いたばかりの写真です。','解説の前に少しだけお知らせです。',
    'お二人の席を入れ替えます。','早押しの準備はできましたか。','今の答えは惜しかったですね。',
    '一斉に札を上げてください。','この時点で得点は並んでいます。','拍手が大きくなってきました。',
    'そろそろ次の問題に進みます。','残り時間が少なくなってきましたね。','勝ったのは赤い帽子の方です。',
    '続いて明日の予報をお伝えします。','本番の裏側も少しお見せします。','予定の時間を過ぎてしまいました。',
    '次は夜の放送でお会いしましょう。','今朝もご参加ありがとうございました。'
]

TEST43 = [
    '駅前の特設ステージからお送りします。','会場の時計が九時を指しました。','早速くじを引いていただきます。',
    '結果を集計している間にこちらをご覧ください。','先週の記録を超えられるでしょうか。','今の一球は速かったですね。',
    '次の挑戦者をご紹介します。','視聴者の皆さんも一緒に考えてください。','赤い席から順にお答えください。',
    '写真の真ん中に小さく写っています。','お手元のスイッチを押してください。','各地の気温を確認しましょう。',
    '最終列車の出発時刻が変わります。','しばらく強い風に気をつけてください。','ここで速報が入ってきました。',
    '決勝進出が決まりました。','正解の数を数えてみましょう。','客席から大きな歓声が上がりました。',
    '本日の出演者に拍手をお願いします。','引き続きこちらの番組をお楽しみください。'
]

TEST44 = [
    '朝の市場から生中継です。','小さな切符を手に旅が始まります。','お好きな曲を一つ選んでください。',
    '早口で三回言えますか。','切り替わった瞬間を見逃さないでください。','屋外はすっかり明るくなりました。',
    'ゆっくり深呼吸してみましょう。','私も少し緊張しています。','左の席が先に光りました。',
    'ここで時計を止めてください。','短いヒントをもう一つ出します。','さてこちらは何の音でしょう。',
    '出発まであと十分です。','今週末は各地でお祭りがあります。','すぐ近くで汽笛が聞こえます。',
    '少しずつ雲が切れてきました。','客席の後ろまで届いていますか。','今日の優勝者に大きな拍手をお願いします。',
    '次回は城下町を散歩します。','明日も元気にお会いしましょうね。'
]

TEST45 = [
    '少し早めにスタートしましょう。','早速出席を確認します。','西口から会場までは徒歩五分です。',
    'さっきの一言が気になりますね。','次の曲は初めて聴く方も多いでしょう。','好きな季節を教えてください。',
    '近くの席にお掛けください。','仕切り直して第二問です。','口笛の音が聞こえてきました。',
    '一週間の出来事をまとめました。','出場者の皆さんが揃いました。','正直な感想を聞かせてください。',
    '拍手に包まれての登場です。','最初の一歩を踏み出しました。','少し難しくなってきましたよ。',
    '日差しが強くなりそうです。','続いて交通情報です。','各駅停車をご利用ください。',
    '明日の集合時刻をお知らせします。','それでは皆さん素敵な一日を。'
]

TEST46 = [
    '今朝のニュースを短くまとめてお届けします。','空の様子が変わってきましたね。','金曜日の朝はいかがお過ごしですか。',
    'スタジオには新しい仲間が来ています。','先に自己紹介をお願いします。','今のお話をもう一度聞いてみましょう。',
    'あちらに見える建物が目印です。','駅からはバスで五分ほどです。','会場の皆さんも声を合わせてください。',
    'ヒントは画面の右上にあります。','制限時間は三十秒です。','最後に一枚だけカードを引いてください。',
    'お見事です、全問正解です。','それでは二人の答えを比べてみます。','来週のお題を発表しましょう。',
    '雨が上がって虹が出ています。','帰り道は足元にご注意ください。','この後は音楽の時間です。',
    '本日もたくさんのメッセージをいただきました。','明日は少し早い時間に始まります。'
]

TEST47 = [
    'マイクの位置を少し直します。','こちらから順に発表していきますね。','小さな拍手が聞こえました。',
    'では次の組に交代しましょう。','一緒に手拍子をお願いします。','今朝の一枚をご覧ください。',
    'この曲の題名をご存じですか。','さあ、出発の合図です。','お隣の席の方にも聞いてみます。',
    '先に三つ取ったら勝ちです。','それでは一度音を止めますね。','まだ答えは言わないでください。',
    '入り口に切符をご用意しました。','急いで次の場所へ向かいます。','あちらのチームも追いつきました。',
    '残った数字を足してみましょう。','本番前の様子を少しだけどうぞ。','もうすぐ休憩が終わります。',
    '今の一言が決め手になりました。','お昼のニュースに切り替わります。'
]

TEST48 = [
    '次のお題は時計の仕組みです。','少しだけ画面を拡大します。','新しい問題が届きましたよ。',
    '昨日の続きから始めますね。','二人の答えを並べてみましょう。','ここで一つお願いがあります。',
    'どの色が一番多いでしょうか。','手元の数字を確かめてください。','皆さんの予想は当たりましたか。',
    'そろそろ答えを発表します。','今日は窓の外が明るいですね。','最初の一歩が難しいんです。',
    '今の音に気づきましたか。','それでは右の画面をご覧ください。','このあと少し席を外します。',
    'お待たせしました、再開です。','拍手の中で幕が開きました。','先週より速くなりましたね。',
    'ひとまずここまでにしましょう。','また次の時間にお会いします。'
]

TEST49=['朝の放送を始めましょう。', 'ここで一度時計を見てください。', 'そちらの席から見えますか。', '次の曲は静かに始まります。', '昨日の答えを覚えていますか。', '小さな拍手が聞こえます。', '赤い印に注目しましょう。', '今日は何から話しましょうか。', '続いて届いたお便りです。', '先ほどの数字を訂正します。', '二つの図を重ねてみます。', '明日の予報も確認しましょう。', '少しだけ音を下げますね。', '机の上に置いてください。', 'ここから後半に入ります。', '一緒に声を出してみましょう。', '今夜も最後までお楽しみください。', 'この先は急な坂道です。', '次の場所へ移動します。', 'それではお返しします。']

def expansion_cut(j,m,n,blend,arm):
    # Keep total duration and the original join. Split only expansions.
    if n<=m or (arm and n-m>arm): return None
    return isolated_cut(j,m,n,blend,2)

def isolated_cut(j,m,n,blend,arm):
    # J47: decompose v3 vs whole. Arms 1 and 2 partition arm 0.
    t=vowel_cut(j,m,n,blend,1)
    if t is None or (arm==1 and n>=m) or (arm==2 and n<=m):
        return None
    return t

def vowel_cut(j,m,n,blend,arm):
    # Fixed J42 control, J45 vowel minimum, and its one-frame neighbour.
    t=limited_cut(j,m,n,blend,2)
    if t is None or n>=m or arm==0: return t
    return t if n-t>=arm+2 else None

def side_cut(j,m,n,blend,arm):
    # J44 min3 bundled two different interventions. Isolate each vs skip.
    t=limited_cut(j,m,n,blend,2)
    if t is None or n>=m: return t
    if (arm==1 and t<3) or (arm==2 and n-t<3): return None
    return t

def short_cut(j,m,n,blend,arm):
    # Same skip control as J43. Vary only the minimum target span.
    t=limited_cut(j,m,n,blend,2)
    if t is None or n>=m: return t
    return t if min(t,n-t)>=arm+1 else None

def guarded_cut(j,m,n,blend,arm):
    # Keep J42 skip as control. Test stricter guards only on contractions.
    target=limited_cut(j,m,n,blend,2)
    if target is None or n>=m or arm==0: return target
    if arm==1 and target!=round(n*j/m): return None
    if arm==2 and min(target,n-target)<2: return None
    return target

def limited_cut(j,m,n,blend,arm):
    # Only guard contractions. Limit the departure from proportional
    # mapping to one frame, or preserve the original joined span entirely.
    if m==n: return None
    proportional=round(n*j/m)
    if n>m or arm==0 or abs(blend-proportional)<=1: return blend
    if arm==2: return None
    return proportional+(1 if blend>proportional else -1)

def load(side):
    cuts={}
    for p in range(13):
        for row in (mx.root/'research-cuts-v1'/f'{side}-{p:02d}.tsv').read_text().splitlines():
            i,a,b,k=map(int,row.split())
            if not a<k<b or (i,a) in cuts: raise ValueError('cuts')
            cuts[i,a]=(k-a,b-a)
    cases=(mx.pilot/'cases.txt').read_text().splitlines()
    if set(cases).intersection(LINES + NEW_LINES + TEST41 + TEST42 + TEST43 + TEST44 + TEST45 + TEST46 + TEST47 + TEST48 + TEST49): raise ValueError('overlap')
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

def trial(bank,line,cuts,model,local=False, direction=False,guard=False,strict=False,short=False,asymmetric=False,vowel=False,isolated=False,expansion=False,query49=False):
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
        if query49:
            # One extra frame only. Compare source cut with two estimates
            # available at runtime from query duration alone.
            if n==m+1 and 0<k<m:
                for frames,cut in zip(arms,(j,k,max(1,k-1))):
                    frames[a:a+cut]=rows[:cut]
                    frames[a+cut:b]=stretch(rows[cut:],n-cut)
            continue
        _,share,_,blend=predict(model,keys[a],n)
        # Only the origin of the two timing estimates changes in panel 40.
        if local:
            share=blend
            blend=max(1,min(n-1,round((j+n*j/m)/2)))
        for idx,(frames,t) in enumerate(zip(arms,(share,blend,k))):
            if guard:
                t=(expansion_cut if expansion else isolated_cut if isolated else vowel_cut if vowel else side_cut if asymmetric else short_cut if short else guarded_cut if strict else limited_cut)(j,m,n,blend,idx)
                if t is None: continue
            elif direction:
                # Arm 0 retimes only expansions, arm 1 only contractions,
                # arm 2 both. Untouched spans retain exact joined bytes.
                if n==m or (idx==0 and n<m) or (idx==1 and n>m):
                    continue
                t=blend
            frames[a:a+t]=stretch(rows[:j],t)
            frames[a+t:b]=stretch(rows[j:],n-t)
    return [base]+[base[:16]+x.tobytes() for x in arms],sorted(truth)

def run(side,panel):
    if side not in (0,1) or panel not in (39,40,41,42,43,44,45,46,47,48,49): raise ValueError('args')
    engine=mx.ak.Engine()
    args=load(side)
    diffs=[]
    changes=[]
    for text in (TEST49 if panel==49 else TEST48 if panel==48 else TEST47 if panel==47 else TEST46 if panel==46 else TEST45 if panel==45 else TEST44 if panel==44 else TEST43 if panel==43 else TEST42 if panel==42 else TEST41 if panel==41 else NEW_LINES if panel==40 else LINES):
        q=engine.create_audio_query(text,69)
        line=mx.ak.rows(q.accent_phrases)
        scores,starts=trial(args[1],line,args[0],args[2],panel>=40,panel==41,panel>=42,panel==43,panel==44,panel==45,panel==46,panel==47,panel==48,panel==49)
        ref=features(mx.ak.audio(engine.synthesis(q,69)),24000)
        if not starts or not ref.any(): raise ValueError('reference')
        metrics=np.stack([measure(mx.play(s),ref,starts) for s in scores])
        pairs=[(1,0),(2,0),(3,0),(2,1)]
        if panel>=42: pairs.append((3,1))
        if panel>=44: pairs.append((3,2))
        diffs.append([metrics[i]-metrics[j] for i,j in pairs])
        changes.append([scores[i]!=scores[j] for i,j in pairs])
    d=np.array(diffs)
    if not np.isfinite(d).all(): raise ValueError('metrics')
    print(json.dumps(dict(side=side,panel=panel,n=len(d),params=[.065,5,10],
        comparisons=["source-whole","query-whole","early-whole","query-source","early-source","early-query"] if panel==49 else ["expand-whole","max1-whole","max2-whole","max1-expand","max2-expand","max2-max1"] if panel==48 else ["v3-whole","contract-whole","expand-whole","contract-v3","expand-v3","expand-contract"] if panel==47 else ["skip-whole","v3-whole","v4-whole","v3-skip","v4-skip","v4-v3"] if panel==46 else ["skip-whole","c3-whole","v3-whole","c3-skip","v3-skip","v3-c3"] if panel==45 else ["skip-whole","min2-whole","min3-whole","min2-skip","min3-skip","min3-min2"] if panel==44 else ["skip-whole","aligned-whole","min2-whole","aligned-skip","min2-skip"] if panel==43 else ["both-whole","cap-whole","skip-whole","cap-both","skip-both"] if panel==42 else ['expand-whole','shrink-whole','both-whole','shrink-expand'] if panel==41 else ['pool-whole','source-whole','query-whole','source-pool'] if panel==40 else ['share-whole','blend-whole','query-whole','blend-share'],
        changed=np.sum(changes,0).tolist(),delta=d.mean(0).tolist(),
        tail=np.sort(d,axis=0)[-2:].mean(0).tolist(),
        wins=(d < -1e-7).sum(0).tolist(),losses=(d > 1e-7).sum(0).tolist())))
if __name__=='__main__':
    run(*map(int,sys.argv[1:]))
