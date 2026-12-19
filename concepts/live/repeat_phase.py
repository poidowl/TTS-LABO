"""J53. Change only the phase of repeated rows in consonant-bearing units."""
import os
import sys
import json
import numpy as np
import day_pair as d

TEXTS = """ただいまの曲はいかがでしたか。
そろそろお昼の時間が近づいてきました。
次の挑戦者を拍手でお迎えしましょう。
このあと舞台の裏側をご紹介します。
週末の予定はもう決まりましたか。
画面の左上に注目してください。
先ほどのお便りをもう一度読みます。
ここでいったん休憩に入りましょう。
まもなく二回目の投票を締め切ります。
いま聞こえたのは何の音でしょうか。
結果が出るまで少しお待ちくださいね。
午後の部は三時から始まります。
会場の外は雨が上がったようです。
それでは今日のゲストをお呼びします。
残り時間が少なくなってきましたよ。
皆さんからの質問を受け付けています。
準備が整ったところで始めましょう。
この差をどうやって縮めるのでしょう。
続いて台所からの中継です。
最後までお付き合いいただき感謝します。""".splitlines()


FRESH = """朝の放送にようこそ、準備はできましたか。
この曲の題名を当ててください。
画面の右端で星が光っています。
会場の拍手がこちらまで届きました。
ちょっと待って、今の音をもう一度。
風が強いので窓を閉めましょう。
お昼のニュースを短くお伝えします。
まさかの展開に私も驚きました。
今週の一番人気はどれでしょうか。
お客様に大切なお知らせがあります。
紫のボタンを押すと何が起こるかな。
本日の受付はここで終了します。
小さな変化に気づいた人はいますか。
さっきの答えを発表してもいいですか。
星空の写真を送ってくれてありがとう。
次の曲まであと十秒です。
今日は少しだけ寄り道して帰ります。
お茶を飲みながらゆっくり聞いてね。
最後の一問は私から出します。
明日の朝もここでお会いしましょう。""".splitlines()


def main(side, panel):
    assert panel in (53, 54) and not set(FRESH).intersection(TEXTS)
    texts = TEXTS if panel == 53 else FRESH
    assert side in (0, 1) and len(texts) == len(set(texts)) == 20
    assert not set(texts).intersection(d.TEXTS + (d.mx.pilot/'cases.txt').read_text().splitlines())
    engine = d.mx.ak.Engine()
    _, bank, _ = d.load(side)
    scores, changes = [], []
    for text in texts:
        q = engine.create_audio_query(text, 69)
        line = d.mx.ak.rows(q.accent_phrases)
        # Frequencies in quarter Hz. 65536 exceeds the largest encoded value.
        paths = [d.replay(bank, line, False, min_phase_q=k) for k in (12000, 65536, 1)]
        changes.append([b != paths[0] for b in paths[1:]])
        for b in paths[1:]:
            assert b[:16] == paths[0][:16]
            diff = d.mx.unpack(b) != d.mx.unpack(paths[0])
            diff[:, 3:96:4] = False
            assert not diff.any()
        ref = d.features(d.mx.ak.audio(engine.synthesis(q, 69)), 24000)
        starts = dict(d.boundaries(line))
        scores.append([d.measure(d.mx.play(b), ref, starts) for b in paths])
    s = np.asarray(scores)
    assert s.shape == (20, 3, 3) and np.isfinite(s).all()
    delta = s[:, 1:] - s[:, :1]
    print(json.dumps(dict(side=side, panel=panel, n=len(s), params=[.065, 5, 10],
        phase=['above_or_at_3k', 'off', 'all'], metrics=['shape','motion','attack'],
        changed=np.sum(changes, axis=0).tolist(), baseline=s[:,0].mean(0).tolist(),
        delta=delta.mean(0).tolist(), tail=np.sort(delta,axis=0)[-2:].mean(0).tolist(),
        wins=(delta < -1e-7).sum(0).tolist(), losses=(delta > 1e-7).sum(0).tolist())))


if __name__ == '__main__':
    # The relay already launches jobs at low priority. Never renice its child.
    main(*map(int, sys.argv[1:]))
