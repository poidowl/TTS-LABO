# TTS-LABO 研究案内 / Research map

声のどの情報を残すと、言葉と話者の個性が耳に届くか。  
Which cues preserve intelligibility and speaker identity?

## いまの館内地図（2027-01-02） / Current buildings

`main` は正面玄関のパンフレットや。実験コードは各ブランチ（実験棟）に置いたまま、ここから行き先だけ辿れるようにしとく。  
`main` stays the front pamphlet. Experiment code lives on the branches below; this page is the directory.

旧系統の **KOE1（52 B / 10 ms）** は前の世代。このページ後半の Astra / KOE1 案内は、その世代の地図として残しとる。  
The older **KOE1 (52 B / 10 ms)** line is the previous generation. The Astra notes further down still describe that generation.

|棟 / Building|行き先 / Where|いま確認できたこと / What the branch actually holds|
|---|---|---|
|発声棟（口） / Mouth|[`Neon`](https://github.com/poidowl/TTS-LABO/tree/Neon) `48dc2b0` · [`Neon-dm-restart`](https://github.com/poidowl/TTS-LABO/tree/Neon-dm-restart) · 入口 [`neon/dm/README.md`](https://github.com/poidowl/TTS-LABO/blob/Neon/neon/dm/README.md) · [`neon/dm/langs/`](https://github.com/poidowl/TTS-LABO/tree/Neon/neon/dm/langs)|`DM10 → DM06` の再開。話者中立の **12 B / 10 ms** 篩（sieve）と、連続 ODE 3本（Eq. 4.1–4.3）。`Neon-dm-restart` の先頭は DM10 Crystal-4。`Neon` はその再開を取り込んだあと、DM12（Crystal-H1）と 5.5–8.5 kHz の hiss 修正を経て、先頭は日本語 `langs` 受け皿の合流。`neon/dm/README.md` の見出しはまだ DM10 のまま。|
|知覚・認識棟（耳） / Ear|[`mimi`](https://github.com/poidowl/TTS-LABO/tree/mimi) · [`round22/README.md`](https://github.com/poidowl/TTS-LABO/blob/mimi/concepts/genesis/mimi_asr/round22/README.md) · Unified Gate は `main` の [`src/unified_gate.mjs`](../../src/unified_gate.mjs)|**MIMI R22**、生 **1.40 MB** の純DSP音素認識と強制整列。`mimi` と `carbon/mimi-r22-heavyweight-slayer` は同じ先頭。Unified Gate は **8関門**（`MIMI_01` / `VOWEL_SOBRIETY` / `CROSS_BAND_LINK_01` / `AIR_CARESS_1D` / `MIRROR_31_CORE` / `MIRROR_31_DIAG` / `YATA_EAR_F79_F93` / `AXES_10_PHYSIOLOGY`）。関門の本体は `main` にもある。`concepts/genesis/mimi_asr/README.md` の年表は R18 付近で止まっとるので、現行は `round22/` を見る。|
|文献図書館 / Library|[`docs/paper-ears-kansai-pitch`](https://github.com/poidowl/TTS-LABO/tree/docs/paper-ears-kansai-pitch) · [`PAPER-EARS.md`](https://github.com/poidowl/TTS-LABO/blob/docs/paper-ears-kansai-pitch/concepts/astra/PAPER-EARS.md)|置き場は `concepts/astra/PAPER-EARS.md`。2027-01-02 時点の先頭（`4a8a266`）では、リンク付き文献行 **692**、「ラボで試す / ラボで何を一つ試す」**635**。602文献・583反証フックという数字は、この先頭ファイルとは一致せん。`main` 側の同名ファイルは初版の短い索引。|
|出荷工場・放送局 / Ship & broadcast|[`poidowl/genesis`](https://github.com/poidowl/genesis) · [`LIVE_MACHINE`](https://github.com/poidowl/TTS-LABO/tree/LIVE_MACHINE) · 本番コードは [`LIVE`](https://github.com/poidowl/TTS-LABO/tree/LIVE)|`genesis` は別館の軽量配布エンジン。`quickstart.py` あり（`fit` / `say`）。`LIVE_MACHINE` はコード置き場やなく、[`MACHINE_STATUS.md`](https://github.com/poidowl/TTS-LABO/blob/LIVE_MACHINE/MACHINE_STATUS.md) と [`ONAIR_HOOKUP.md`](https://github.com/poidowl/TTS-LABO/blob/LIVE_MACHINE/ONAIR_HOOKUP.md) の放送・実機掲示板。ホスト結果の自動更新は 2027-01-02 も動いとる。|

エージェントは、聞きたい仕事に合わせて上のブランチを checkout すればええ。`main` へ実験コードを戻す必要はない。  
Agents: check out the branch for the job. Experiment code does not need to land on `main`.

## 実験の入口 / Where to start（KOE1 世代）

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
|DM10|12 B / 10 ms の話者中立篩。先頭マジックは `DM10`。`main` には無く、発声棟 [`Neon`](https://github.com/poidowl/TTS-LABO/blob/Neon/neon/dm/format12.mjs) にある / Speaker-neutral 12 B sieve on `Neon`, not on `main`|[format12.mjs](https://github.com/poidowl/TTS-LABO/blob/Neon/neon/dm/format12.mjs)|
|FS01|132 B / 10 ms の出口フレーム。`main` には無く、[`Neon` の fs01.mjs](https://github.com/poidowl/TTS-LABO/blob/Neon/neon/dm/fs01.mjs) / 132 B exit frames on `Neon`|[fs01.mjs](https://github.com/poidowl/TTS-LABO/blob/Neon/neon/dm/fs01.mjs)|
|MIMI22|1.40 MB の純DSP音素認識器。波形コーデックではない / 1.40 MB pure-DSP phone recognizer, not a waveform codec|[round22](https://github.com/poidowl/TTS-LABO/blob/mimi/concepts/genesis/mimi_asr/round22/README.md)|

## 結果の読み方 / Interpreting the evidence

- **観測 / Observed** — 116.80秒の1試料で、弱い無声音の帯域音量誤差は初代3.11 dB、24帯域・下限−115 dBで2.21 dB。[条件と全結果](README.md)。  
  On one recording, the weak-unvoiced band-level error fell from 3.11 to 2.21 dB. This measures level fidelity. Perceived roughness still needs a listening test.
- **注意 / Caveat** — 144版は通し台本で正式65/65、参考11/12。既出の4台本すべてで帯内だったのは54/77。  
  Model 144 reached 65 scored passes plus 11 in-range reference metrics on one script. Only 54 metrics stayed in range across all four familiar scripts. Report both counts and keep missing values visible.
- **次の検証 / Next experiment** — 同じ発話で音量を揃え、条件名を隠して原音・初代・拡張版を比較。ざらつき、聞き取れた言葉、話者の似方を別々に記録する。  
  Blind the labels, match loudness and compare the same utterance across reference, v1 and KEXP. Rate roughness, transcription accuracy and speaker similarity separately.

## 論文の耳 / Paper Ears

`main` の [聴覚・発声の文献索引](PAPER-EARS.md) は初版の短い棚。年末年始に増えた全文は文献図書館ブランチの [PAPER-EARS.md](https://github.com/poidowl/TTS-LABO/blob/docs/paper-ears-kansai-pitch/concepts/astra/PAPER-EARS.md) にある。耳の補完、帯域のまとまり、かわいさ、息、位相。論文が実際に測ったことから、ラボで試せる比較へ。  
The [short index on `main`](PAPER-EARS.md) is the first edition. The year-end expansion lives on the library branch: [PAPER-EARS.md](https://github.com/poidowl/TTS-LABO/blob/docs/paper-ears-kansai-pitch/concepts/astra/PAPER-EARS.md).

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
