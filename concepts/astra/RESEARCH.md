# TTS-LABO 研究案内 / Research map

声のどの情報を残すと、言葉と話者の個性が耳に届くか。  
Which cues preserve intelligibility and speaker identity?

## 実験の入口 / Where to start

|問い / Question|実装 / Entry point|観察するもの / What to inspect|
|---|---|---|
|かなだけで独立合成できるか？ / Standalone kana synthesis?|[Astra Solo 02](talk-mc/solo02/README.md)|Rust標準ライブラリのみ、初代 .koe と WAV / No Carbon score or waveform|
|お手本の波形は必要か？ / Can we skip guide PCM?|[Solo 01](talk-mc/solo/README.md)|母音の除外・波形生成の省略・50文＋追加10文 / Masked vowels and score-only synthesis|
|子音をどうつなぐか？ / How do consonants connect?|[Astra Talk MC](talk-mc/README.md)|司会の調音実験5回と単独テスト / Five live MC trials and standalone Rust checks|
|測定器は良い声も誤判定するか？ / Does the metric flag good references?|[差分の鏡 / Differential Mirror](../../README.md)|理想棚の誤検出、無音を挟む連結 / False positives and concatenation across pauses|
|別実装でも鳴るか？ / Can another implementation play it?|[初代 JS](../koe/README.md) ↔ [Astra Python](README.md)|KOE1 v1 の双方向テスト / Two-way codec checks below|
|息のざらつきはどこから来るか？ / Where does breath roughness arise?|[experiment.py](experiment.py)|復元処理、帯域数、保存下限 / Synthesis, band count and storage floor|
|声をどう作るか？ / How is a voice produced?|[KoeScript / Air Tracer](../koe-script/README.md) · [A005](gesture/angel.mjs)|物理モデルと動作列を別々に評価 / Evaluate the tract model and gesture sequences separately|
|どの特徴が外れたか？ / Which cues differ?|[77指標 / Voice metrics](../../tools/voice-metrics-77/README.md)|台本・窓長・欠測・判定区分 / Script, window length, missing values and status|

ルートの純JS・Zero-FFTは基本ワークベンチの説明。AstraのコーデックはPythonとFFTを使う。  
The root workbench describes a pure JS, zero-FFT approach. The Astra codec uses Python and FFTs.

## ラボの外にあるヒント / Neighboring fields

下は外部研究から借りた問い。TTS-LABOでの検証結果ではない。  
These are questions to try, not findings from TTS-LABO.

- **声の知覚と kawaii / Voice perception and kawaii.** [Super Kawaii Vocalics](https://arxiv.org/abs/2507.06235) では、声の高さや響きの調整がかわいさに効く範囲は声によって異なった。ラボでは同じ台詞・音程・音量で、音から音への響きのつながりだけを変える。「かわいい」「幼く聞こえる」「聞き取りやすい」は別々に記録し、どちらでもない回答も残す。  
  The study found voice-dependent effects of pitch and formant changes. Try changing only resonance transitions while holding the line, pitch contour, and loudness fixed. Record cuteness, perceived age, and intelligibility separately; allow no preference.
- **電子楽器と歌声合成 / Digital instruments and singing synthesis.** [IRCAMの歌声合成研究](https://ressources.ircam.fr/fr/media/xd989f0) は、歌詞を声にすることと、歌い方を制御することを分けて考える入口。漫才の台詞でも、同じ台詞・声色のまま間だけを変え、ツッコミの聞こえ方が変わるか比べる。  
  Borrow the distinction between producing the words and shaping the performance. For a comedy line, keep the words and timbre fixed and vary only the pause before the retort.
- **作りながら調べるHCI / Research through Design.** [Research through Design](https://doi.org/10.1145/1240624.1240704) を手がかりに、耳で気づいたこと、LLMが試した変更、聴き比べ、指標との食い違い、次に変えた判断を一例ずつ残す。「こもるのに高得点」などの反例も記録する。  
  Document one iteration at a time: the listening observation, the LLM's change, the comparison, where the score and the ear disagreed, and how the next decision changed. Keep counterexamples.

## 最初の確認 / First check

リポジトリ直下から実行。Python 3.10+、Node.js 22。録音不要。  
Run from the repository root. Use Python 3.10+ and Node.js 22. No recordings required.

```sh
cd concepts/astra
python -m pip install -r requirements.txt
python -m unittest test_astra test_interop
```

[test_interop.py](test_interop.py) は、無音・250 Hzの音・雑音を含む24,037サンプルを生成する。JSで書いてPythonで読み、逆方向でも試す。形式、端数フレーム、合成後の長さ、主周波数、雑音区間の出力を確認する。  
The test encodes in JS and decodes in Python, then reverses the roles. Its synthetic 24,037-sample fixture checks framing, including a partial last frame, duration, dominant frequency and noise output. Passing says nothing about naturalness or speaker identity.

## 形式を見分ける / Identify the format

拡張子だけで判別しない。先頭4バイトと続くリトルエンディアンの16ビット値を読む。  
Check the first four bytes and the following little-endian 16-bit field before choosing a decoder.

|識別子 / Header|意味 / Meaning|再生先 / Decoder|
|---|---|---|
|KOE1, 1|52 B / 10 ms、非周期成分はFFTビン当たりの平均パワー / Mean power per bin|[astra.py](astra.py) · [JS v1](../koe/src/koe_codec.mjs)|
|KOE1, 2|同じサイズでも帯域積分パワー / Same size, integrated band power|[KoeScript codec](../koe-script/src/koe_codec.mjs)|
|KOE1, 0xA005, model 144|可変長の発声動作 / Variable-length gestures|[gesture/cli.mjs](gesture/cli.mjs)|
|KEXP|試験用。上位バイトは非周期帯域数、下位は下限の絶対値 / Experimental band count and absolute dB floor|[astra.py](astra.py)|

## 結果の読み方 / Interpreting the evidence

- **観測 / Observed** — 116.80秒の1試料で、弱い無声音の帯域音量誤差は初代3.11 dB、24帯域・下限−115 dBで2.21 dB。[条件と全結果](README.md)。  
  On one recording, the weak-unvoiced band-level error fell from 3.11 to 2.21 dB. This measures level fidelity. Perceived roughness still needs a listening test.
- **注意 / Caveat** — 144版は通し台本で正式65/65、参考11/12。既出の4台本すべてで帯内だったのは54/77。  
  Model 144 reached 65 scored passes plus 11 in-range reference metrics on one script. Only 54 metrics stayed in range across all four familiar scripts. Report both counts and keep missing values visible.
- **次の検証 / Next experiment** — 同じ発話で音量を揃え、条件名を隠して原音・初代・拡張版を比較。ざらつき、聞き取れた言葉、話者の似方を別々に記録する。  
  Blind the labels, match loudness and compare the same utterance across reference, v1 and KEXP. Rate roughness, transcription accuracy and speaker similarity separately.

## 論文の耳 / Paper Ears

[聴覚・発声の文献索引](PAPER-EARS.md)：耳の補完、帯域のまとまり、かわいさ、息、位相。論文が実際に測ったことから、ラボで試せる比較へ。  
[Listening research and experimental controls](PAPER-EARS.md): what the studies actually measured, and how to test a related question in the lab.

## 実験メモ / Experiment record

```text
問い / Question:
コミット・実装・形式 / Commit, implementation, format:
試料ID・長さ・レート / Sample ID, duration, sample rate:
固定条件と変更点 / Controls and change:
再現コマンド / Reproduction command:
測定値・分母・欠測 / Measurements, denominators, missing values:
聴感と反例 / Listening notes and counterexamples:
未検証の点 / Open questions:
```
