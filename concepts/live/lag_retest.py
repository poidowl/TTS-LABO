"""J56: retest phase-off and intermediate cutoff on fresh lines after mixed J55 tails."""
import sys
import json
import day_pair as d
import numpy as np

LINES = """朝の改札から中継を始めます。
時刻は七時を少し過ぎました。
きょう届いた質問にお答えします。
次の曲は静かなピアノの演奏です。
左の写真には小さな橋が写っています。
続いて各地の空の様子を見てみましょう。
突然ですがここでクイズを出します。
今の拍手は客席まで届いたでしょうか。
今日は風が強くなりそうです。
最後に明日の予定をお伝えします。
夜の広場からお届けしています。
今週の特集は手作りの楽器です。
先ほどの説明をもう少し続けます。
そろそろ投票の受付を締め切ります。
お知らせの後は短い朗読をお送りします。
早速ですが会場の声を聞いてみましょう。
次の場所まで歩いて三分です。
音が途切れた箇所を確認します。
素敵なお話を聞かせていただきました。
また来週この時間にお会いしましょう。""".splitlines()


def curve(x):
    y = np.lib.stride_tricks.sliding_window_view(x, 960)[::24]
    y = y - y.mean(1, keepdims=True)
    k = np.arange(46, 241)
    q = np.c_[np.zeros(len(y)), np.cumsum(y*y, axis=1)]
    r = np.fft.irfft(abs(np.fft.rfft(y, 1920))**2)[:, k]
    scale = np.sqrt(q[:, 960-k]*np.maximum(q[:, -1:] - q[:, k], 0))
    return np.divide(r, scale, out=np.full_like(r, np.nan), where=scale>0)


def compare(signals):
    # Same time and lag support in all conditions. Keep the two questions separate.
    n = min(map(len, signals))
    if max(map(len, signals))-n > 720:
        raise ValueError('length mismatch')
    sums = np.zeros((3, 2))
    count = 0
    for a in range(0, n-959, 2400):
        r = np.array([curve(x[a:min(n, a+3336)]) for x in signals])
        valid = np.isfinite(r).all(axis=(0, 2))
        count += int(valid.sum())
        r = r[:, valid]
        # Pair every short lag with exactly triple its lag, no maximization.
        span = r[:, :, :35] - r[:, :, 3*np.arange(46,81)-46]
        # Negative part of the correlation curve, including zeros elsewhere.
        trough = np.minimum(r, 0)
        for i, feature in enumerate((span, trough)):
            sums[:, i] += abs(feature[1:] - feature[:1]).mean(axis=2).sum(axis=1)
    if not count:
        raise ValueError('no common frames')
    return sums/count, count


def main(side, panel):
    t = np.arange(-20,21)
    fir = np.sinc(t/2)*np.kaiser(41,5)
    fir /= fir.sum()
    assert side in (0,1) and panel == 56
    assert not set(LINES).intersection((d.mx.pilot/'cases.txt').read_text().splitlines())
    engine = d.mx.ak.Engine()
    _, bank, _ = d.load(side)
    scores, changes, frames = [], [], []
    for text in LINES:
        q = engine.create_audio_query(text, 69)
        line = d.mx.ak.rows(q.accent_phrases)
        paths = [d.replay(bank, line, False, min_phase_q=k) for k in (12000,65536,24000)]
        changes.append([b != paths[0] for b in paths[1:]])
        ref = np.asarray(d.mx.ak.audio(engine.synthesis(q,69)), dtype=float)
        audio = [d.mx.play(b) for b in paths]
        signals = [ref]+[np.convolve(x.astype(float),fir,'same')[::2] for x in audio]
        err, count = compare(signals)
        frames.append(count)
        f = d.features(ref,24000)
        starts = dict(d.boundaries(line))
        scores.append(np.column_stack(([d.measure(x,f,starts) for x in audio], err)))
    s = np.asarray(scores)
    assert s.shape == (20,3,5) and np.isfinite(s).all()
    delta = s[:,1:] - s[:,:1]
    print(json.dumps(dict(side=side,panel=panel,n=len(s),params=[.065,5,10],
        phase=['above_or_at_3k','off','above_or_at_6k'],metrics=['shape','motion','attack','lag_vs_triple','negative_curve'],
        frames=sum(frames),changed=np.sum(changes,axis=0).tolist(),
        delta=delta.mean(0).tolist(),tail=np.sort(delta,axis=0)[-2:].mean(0).tolist(),
        wins=(delta < -1e-7).sum(0).tolist(),losses=(delta > 1e-7).sum(0).tolist())))


if __name__ == '__main__':
    main(*map(int, sys.argv[1:]))
