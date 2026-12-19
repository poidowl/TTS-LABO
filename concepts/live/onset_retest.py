"""J57: retain the existing phase edits only near consonant starts."""
import sys
import json
import day_pair as d
import numpy as np
from lag_retest import compare

LINES = """拍手の合図は白い旗です。
次の景品を箱から出しますね。
七番の席から声が届きました。
天気図を少し拡大します。
受付の時計が正午を指しました。
ここで曲名を発表しましょう。
小さな鈴が鳴ったら交代です。
昨日の続きから読み上げます。
こちらの写真は港の朝です。
速報が入ったのでお伝えします。
一番奥の扉が開きました。
黄色い札を高く掲げてください。
次の区間は坂が続きます。
新しい記録を黒板に書きます。
観客席にマイクを戻しますね。
今夜の献立を順に紹介します。
出発まであと七分あります。
最後の一票を数えてみましょう。
風向きが少し変わったようです。
明日の集合場所は駅の北口です。""".splitlines()


def keep_onsets(base, off, starts):
    # attack measures motion s-1..s+2, hence frame support s-1..s+3.
    original = d.mx.unpack(base)
    rows = d.mx.unpack(off).copy()
    assert base[:16] == off[:16] and original.shape == rows.shape
    for start in starts:
        window = slice(max(0, start-1), start+4)
        rows[window] = original[window]
    return off[:16]+rows.tobytes()


def main(side, panel):
    t = np.arange(-20,21)
    fir = np.sinc(t/2)*np.kaiser(41,5)
    fir /= fir.sum()
    assert side in (0,1) and panel == 57
    assert not set(LINES).intersection((d.mx.pilot/'cases.txt').read_text().splitlines())
    engine = d.mx.ak.Engine()
    _, bank, _ = d.load(side)
    scores, changes, frames = [], [], []
    for text in LINES:
        q = engine.create_audio_query(text, 69)
        line = d.mx.ak.rows(q.accent_phrases)
        paths = [d.replay(bank, line, False, min_phase_q=k) for k in (12000,65536)]
        paths.append(keep_onsets(*paths, dict(d.boundaries(line))))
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
        phase=['above_or_at_3k','off','onset_only'],metrics=['shape','motion','attack','lag_vs_triple','negative_curve'],
        frames=sum(frames),changed=np.sum(changes,axis=0).tolist(),
        delta=delta.mean(0).tolist(),tail=np.sort(delta,axis=0)[-2:].mean(0).tolist(),
        wins=(delta < -1e-7).sum(0).tolist(),losses=(delta > 1e-7).sum(0).tolist())))


if __name__ == '__main__':
    main(*map(int, sys.argv[1:]))
