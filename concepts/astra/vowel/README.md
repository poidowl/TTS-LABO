# Vowel 01 · 「あ」の交換試験 / Component swaps

A zero-weight, opt-in experiment on the KOE1 v2 output of the Angel resolver.
The stock resolver and renderer remain unchanged. Run from concepts/astra/vowel.

    mkdir private-a
    node test.mjs
    node build.mjs private-a

Open private-a/index.html for six blind comparisons, kana synthesis and WAV / KOE1 v2 export. The standalone Node module has no package dependencies.

    import {resolveOpenA,renderAngel} from './private-a/parrot-a.mjs'
    const koe = resolveOpenA('あしたも、いいてんきだね。', 0.5)
    const wav = renderAngel(koe)

Specify strength explicitly (0 original, 0.5 half, 1 full). The module defaults to full, the free input slider to half. The output is the compatibility v2 stream. A005-specific renderer effects are outside the experiment. Redistribute with the repository MIT license.

## 補正

A005・144版のイベント列から vowel かつ始点・終点とも a のフレームだけを選ぶ。
有声28帯域に、中心270 / 840 / 1460 / 3100 Hz、標準偏差170 / 210 / 280 / 700 Hz、
高さ−6 / +11 / +6 / +7 dBのガウス曲線の和を加える。前後3フレームで寄与を弱め、
基本周波数から10.8 kHzまでの各倍音での推定パワー和を補正前に合わせて再量子化。
数値は探索用の手設定。学習済みウェイト・録音・辞書の追加なし。別母音への遷移は対象外。

## 録音の交換試験

Astra analysis.py で同じ24 kHzモノラルPCM16から作ったv1を指定する。出力先は新規。
音声とその復元可能なデータを含むので手元で扱う。

    python study.py angel24.wav angel.koe talk24.wav talk.koe private-swaps

12 kHzへ変換し、30 ms窓、12次LPCの共役根から共鳴候補を推定。
F0 185〜395 Hz、100 ms中7フレーム以上でF1 670〜1100 Hz、F2 1150〜1920 Hz
などで選別。録音中の「あ」の正解ラベルはない。高いF0では倍音の誤認に注意。
Talkの候補を見て曲線を設計した。未知データでの検証は未実施。Angelの候補は
基本音優勢でTalkと大きく違うため別掲。録音と同一長の別ファイルの取り違えは検出しない。

v1の息をv2の帯域パワーに換算し全条件を同一JSレンダラで合成。
中心100 msと前後各40 msを取り出し、中央だけを単独の「あ」の中央10フレームで交換。
音高は中央値を維持して相対軌跡を移植。息・音色は有声帯域パワー和の差で補正。
交換境界はクロスフェードなし。位相は記録された低次8本のみ。包絡変更時は最小位相も変化する。
5帯域（境界150/750/1500/3000/6000/10500 Hz）の原音−80 dBFS超のセルで
復元と原音のdB差からフレーム内の平均差を引き、絶対値を平均。各候補を等重みで集計。
小さいほど原音に近い。聴取者の自然さ・母音正答率・話者性を測る尺度ではない。

|交換項目|Talk 12区間 dB|Angel 3区間 dB|
|---|---:|---:|
|交換なし|1.185|1.287|
|F0の相対軌跡|1.302|1.517|
|息|2.230|3.439|
|低次位相|1.149|1.530|
|有声包絡・従来|3.632|5.707|
|有声包絡・半分|3.040|7.637|
|有声包絡・全量|3.129|9.168|

半分でTalkは11/12区間が改善、Angelは0/3。全音声への一律適用は保留。
試聴ページの音は全てかなから生成。録音交換試験とは別で、補正の聴感を調べる。
A/B/Cは6通りの固定順で、各条件が各位置に2回。回答は端末内でJSONに保存。

[Talk 02](TALK.md) tests joint vowel and breath substitutions on sample_all_talk.wav.
