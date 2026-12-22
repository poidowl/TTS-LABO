# TTS-LABO 研究案内 / Research map

声のどの情報を残すと、言葉と話者の個性が耳に届くか。  
Which cues preserve intelligibility and speaker identity?

## 実験の入口 / Where to start

|問い / Question|実装 / Entry point|観察するもの / What to inspect|
|---|---|---|
|同じ音をどう分け、何を残すか？ / Which cues survive resynthesis?|[Astra · Genesis](GENESIS.md) · [AKINA × Neon](../akina/neon/README.md)|DM02 の7系統、FS01、入力を使う対照、譜面だけの再演 / Seven stems, independent partials and score-only replay|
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

先頭4バイトで形式を識別する。続くリトルエンディアンの値は KOE1 と DM02 では16ビットの版、ここで扱う FS01 では32ビットの標本化周波数。
Read the four-byte magic first. KOE1 and DM02 carry a 16-bit version next. This FS01 layout carries a 32-bit sample rate instead.

|識別子 / Header|意味 / Meaning|再生先 / Decoder|
|---|---|---|
|KOE1, 1|52 B / 10 ms、非周期成分はFFTビン当たりの平均パワー / Mean power per bin|[astra.py](astra.py) · [JS v1](../koe/src/koe_codec.mjs)|
|KOE1, 2|同じサイズでも帯域積分パワー / Same size, integrated band power|[KoeScript codec](../koe-script/src/koe_codec.mjs)|
|KOE1, 0xA005, model 144|可変長の発声動作 / Variable-length gestures|[gesture/cli.mjs](gesture/cli.mjs)|
|FS01|48 kHz、52 B / 10 ms、独立した部分音10本と残差12帯域 / Independent partials and residual bands|[Astra Python](fs01/README.md) · [JS](../../neon/fs01/fs01_codec.mjs)|
|DM02, 1|48 kHz、8 B / 10 ms、発声指示 / Gesture score|[AKINA NEON 1](../akina/neon/README.md)|
|KEXP|試験用。上位バイトは非周期帯域数、下位は下限の絶対値 / Experimental band count and absolute dB floor|[astra.py](astra.py)|

## 結果の読み方 / Interpreting the evidence

- **観測 / Observed** — 116.80秒の1試料で、弱い無声音の帯域音量誤差は初代3.11 dB、24帯域・下限−115 dBで2.21 dB。[条件と全結果](README.md)。  
  On one recording, the weak-unvoiced band-level error fell from 3.11 to 2.21 dB. This measures level fidelity. Perceived roughness still needs a listening test.
- **注意 / Caveat** — 144版は通し台本で正式65/65、参考11/12。既出の4台本すべてで帯内だったのは54/77。  
  Model 144 reached 65 scored passes plus 11 in-range reference metrics on one script. Only 54 metrics stayed in range across all four familiar scripts. Report both counts and keep missing values visible.
- **次の検証 / Next experiment** — 同じ発話で音量を揃え、条件名を隠して原音・初代・拡張版を比較。ざらつき、聞き取れた言葉、話者の似方を別々に記録する。  
  Blind the labels, match loudness and compare the same utterance across reference, v1 and KEXP. Rate roughness, transcription accuracy and speaker similarity separately.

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
