"""Offline control for copying consonant frames in the ordinary unit bank.
Panel 17 isolates high partial phase on repeated consonant frames after joining.
"""
import sys
import json
import hashlib
import maxi2 as mx
import joins
from maxi2 import np

def band_energy(x,rate):
    step=rate//100
    frames=x[:len(x)//step*step].reshape(-1,step)
    power=abs(np.fft.rfft(frames*np.hanning(step)))[:,:110]**2
    return np.sqrt(power.reshape(len(power),22,5).sum(2))

def features(x,rate):
    bands=band_energy(x,rate)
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

LINES = [
    '拍手をもう一度お願いします。','結果はこのあとすぐです。','聞き取りやすくなりましたか。',
    '今週の話題を紹介します。','今年最後のお知らせです。','試合開始まで少々お待ちください。',
    '次の出番はどちらでしょう。','今日の勝者にひとことどうぞ。','集計が終わったようですね。',
    '最初の質問に戻りましょう。','実況席から失礼します。','こっちの席に来てください。',
    'しっかり聞いてくださいね。','決勝戦が近づいてきました。','特別な企画を用意しました。',
    '残り時間はあと少しです。','司会から一つだけ質問です。','客席の皆さんもご一緒に。',
    '公式のお知らせを確認しましょう。','最後は二人で締めてください。'
]


PHASE_LINES = [
    'お待たせしました。','ここで一曲お届けします。','次は早口言葉です。',
    '拍手でお迎えください。','今夜の企画を発表します。','解説席にお返しします。',
    '先週の結果はこちらです。','今日のお客様をご紹介します。','司会の交代です。',
    '時間いっぱいまで考えてください。','少しだけお付き合いください。','最後に一つお尋ねします。',
    'スタートの合図をお願いします。','素敵な景品を差し上げます。','視聴者の声を聞いてみましょう。',
    '得点を確認してください。','次の勝負はどうでしょう。','早速やってみましょう。',
    '新しい企画が始まります。','このあとも引き続きお楽しみください。'
]


LEVEL_LINES = [
    '今日もたくさんの拍手をお願いします。','こちらが新しい得点です。','きっかけを教えてください。',
    'さっきの答えを聞いてみます。','このあと質問を受け付けます。','次の曲を紹介しましょう。',
    '続いてこちらの企画です。','記録更新なるでしょうか。','勝ったのはどちらですか。',
    '時間が少なくなってきました。','視聴者席から拍手が届きました。','ここで少し休憩します。',
    'お答えは一つだけです。','先ほどの写真はこちらです。','スタジオにお返ししましょう。',
    '結果が確定しました。','実況を担当します。','聞き逃した方にもう一度。',
    'きょう一番の拍手でした。','引き続きお付き合いください。'
]


PEAK_LINES = [
    '拍手の大きさで決めましょう。','今回のゲストはこちらです。','こちらの席にどうぞ。',
    '楽しいお話を聞かせてください。','最初の企画に移ります。','次の曲は何でしょうか。',
    '今日の結果を発表します。','三つの答えが出ました。','ここでクイズの時間です。',
    'きっちり十秒でお願いします。','ちょっと待ってくださいね。','次の質問を読みます。',
    'この写真に注目です。','先ほどの続きから始めます。','勝負の行方が気になります。',
    '特別賞は誰でしょう。','会場の皆さんに聞いてみます。','素敵なお話でしたね。',
    'ここから一気にいきます。','次回の企画もお楽しみに。'
]


def peaks(x, rate, spans):
    # 3-10 kHz, 10 ms window every 2.5 ms. Detect in full context
    # so cutting out a consonant cannot create a peak at the boundary.
    h = rate//400
    w = 4*h
    frames = np.lib.stride_tricks.sliding_window_view(np.pad(x,w//2),w)[::h]
    env = np.linalg.norm(np.fft.rfft(frames*np.hanning(w))[:,30:100],axis=1)
    floor = max(1e-10,.025*env.max())
    candidates = np.flatnonzero((env[1:-1]>env[:-2]) & (env[1:-1]>=env[2:]))+1
    counts = []
    for a,b in spans:
        local = candidates[(candidates>=4*a)&(candidates<4*b)]
        selected = []
        for j in sorted(local,key=lambda k:-env[k]):
            if env[j]<max(floor,.25*env[local].max()):
                break
            if all(abs(j-k)>=4 and env[min(j,k):max(j,k)].min()<.5*env[j] for k in selected):
                selected.append(j)
        counts.append(len(selected))
    return np.array(counts,dtype=int)


def advance(score, spans, attenuation=0):
    # Freeze selection and timing. Detect exact repeats in the unmodified
    # post-join packet, only inside the query's consonant interval.
    raw = mx.unpack(score)
    out = raw.copy()
    seen = moved = 0
    for a,b in spans:
        copies = 0
        for j in range(a+1,min(b,len(raw))):
            if not np.array_equal(raw[j],raw[j-1]):
                copies = 0
                continue
            copies += 1
            seen += 1
            for peak in out[j,:96].reshape(24,4):
                q = int(peak[0])+256*int(peak[1])
                if q >= 12000 and peak[2]:
                    shift = ((q%400)*copies*256+200)//400
                    peak[3] = (int(peak[3])+shift)%256
                    # 2 codes/dB. Never mute a peak or alter residual bands.
                    peak[2] = max(1, int(peak[2])-attenuation)
            moved += int(not np.array_equal(raw[j],out[j]))
    return score[:16]+out.tobytes(),seen,moved


def copies(unit, n):
    # If stretched, each extra frame duplicates one source index.
    return max(0, n - (unit[3] - unit[2]))


def run(side, panel):
    if side not in (0, 1) or panel not in (16,17,18,19):
        raise ValueError('args')
    lines = {16: LINES, 17: PHASE_LINES, 18: LEVEL_LINES, 19: PEAK_LINES}[panel]
    cases = (mx.pilot/'cases.txt').read_text().splitlines()
    if len(set(cases)) != 1000 or set(cases).intersection(lines) or len(set(lines)) != 20:
        raise ValueError('overlap')
    bank = {}
    for i, text in enumerate(cases):
        if (i//100 + i//10%10 + i%10)%2 != side:
            continue
        row = json.loads((mx.root/f'maxi-v1-{side}'/f'{i:04d}.json').read_bytes())
        if row['hash'] != hashlib.sha256(text.encode()).hexdigest():
            raise ValueError('shard')
        for key, ctx, a, b, raw in row['units']:
            frames = np.frombuffer(bytes.fromhex(raw),'u1').reshape(-1,132)
            bank.setdefault(tuple(key),[]).append((ctx,i,a,b,frames))
    consonants = {id(u) for key in bank if key[0] for u in bank[key]}
    engine = mx.ak.Engine()
    original = mx.rank
    counts = [0, 0]
    deltas = []
    changes = []
    events = np.zeros(5,dtype=int)
    for text in lines:
        q = engine.create_audio_query(text,69)
        line = mx.ak.rows(q.accent_phrases)
        starts = {a for key,a,b,ctx in mx.grid(line) if key[0]}
        scores = []
        for arm, weight in enumerate((0.,) if panel >= 17 else (0., 1.6)):
            def rank(u, ctx, n):
                cost = original(u,ctx,n)
                if id(u) in consonants:
                    cost += .48*abs(u[3]-u[2]-n) + weight*copies(u,n)
                return cost
            trace = []
            mx.rank = rank
            try:
                data, _, _ = mx.compile_line(bank,line,trace,continuity=5,pitch_weight=10)
                scores.append(joins.optimize(data,bank,line,trace,.065,0)[0])
            finally:
                mx.rank = original
            if panel >= 17:
                spans = []
                t = 9
                for m in line:
                    a = round(t*256/240)
                    t += round(m[3]*93.75)
                    if m[1] and a in starts:
                        spans.append((a,round(t*256/240)))
                    t += round(m[4]*93.75)
                trial,seen,moved = advance(scores[0],spans)
                if panel >= 18:
                    # Both arms advance phase identically. Change only repeated
                    # high partial amplitudes inside the consonant interval.
                    original_score = scores[0]
                    scores[0] = trial
                    trial,_,_ = advance(original_score,spans,6)
                    moved = int(np.any(mx.unpack(scores[0]) != mx.unpack(trial),axis=1).sum())
                scores.append(trial)
                counts[0] += seen
                counts[1] += moved
                continue
            for item in trace:
                a,b = item['output']
                if a in starts:
                    left,right = item['frames']
                    counts[arm] += max(0,b-a-(right-left))
        changes.append(scores[0] != scores[1])
        if changes[-1]:
            wav = mx.ak.audio(engine.synthesis(q,69))
            ref = features(wav,24000)
            audio = [mx.play(s) for s in scores]
            old,new = [measure(x,ref,sorted(starts)) for x in audio]
            if panel == 19:
                diff = np.any(mx.unpack(scores[0]) != mx.unpack(scores[1]),axis=1)
                touched = [(a,b) for a,b in spans if diff[a:b].any()]
                single = peaks(wav,24000,touched)==1
                first,second = [peaks(x,48000,touched)[single] for x in audio]
                events += [len(first),(first>1).sum(),(second>1).sum(),
                           (first==0).sum(),(second==0).sum()]
            deltas.append(new-old)
        else:
            deltas.append(np.zeros(3))
    d = np.stack(deltas)
    if not np.isfinite(d).all():
        raise ValueError('invalid')
    meta = (dict(mode='phase_only',params=[[.065,.8,0],[.065,.8,3000]],
                 repeats_after_join=counts[0],phase_changed_frames=counts[1])
            if panel == 17 else dict(mode='unit_copy',params=[[.065,.8,0],[.065,.8,1.6]],
                                     copies_before_join=counts))
    if panel >= 18:
        meta = dict(mode='phase_vs_phase_level',params=[[.065,.8,3000,0],[.065,.8,3000,6]],
                    repeats_after_join=counts[0],level_changed_frames=counts[1])
    if panel == 19:
        meta.update(mode='single_peak',single_ref=int(events[0]),
                    multiple=events[1:3].tolist(),missing=events[3:].tolist())
    print(json.dumps(dict(panel=panel,side=side,n=len(d),**meta,
        changed=[sum(changes)],delta=[d.mean(0).round(7).tolist()],
        worst_tenth=np.sort(d,axis=0)[-2:].mean(0).round(7).tolist(),
        wins=[(d < -1e-7).sum(0).tolist()],losses=[(d > 1e-7).sum(0).tolist()])))


if __name__ == '__main__':
    run(*map(int,sys.argv[1:]))
