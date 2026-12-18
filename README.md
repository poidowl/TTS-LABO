# TTS研究所 (`tts-lab` `v0.9.0-core` / Core × Cinderella Zero-Human Autonomous Flagship Branch)

> **Core Branch Hub — 人間デカップリング自律研究エンジン・SHA-256反証連鎖＆憲法ガード・構造的13大盲点スイート・反証保存44件・口語有声同化「ギブス則」・52B `.koe` `1.00x–1.55x` 12/12クリーン調音弾性**
> - **人間ゼロ介入オートパイロット & 憲法ガード (`v0.9.0-core`)**: [`concepts/core/AUTONOMY.md`](concepts/core/AUTONOMY.md) ／ 機械購読キュー: `git show origin/core:concepts/cinderella/handoff_queue.json`
> - **Cinderella Glassbox 聴覚検査器 v0.7 & 52B `.koe` 音素弾性＋早口調音シェーダ (`H13-v1` / `AUTO-H20-v1`)**: [`concepts/cinderella/README.md`](concepts/cinderella/README.md) / [`HANDOFF_ASTRA.md`](concepts/cinderella/HANDOFF_ASTRA.md)
> - **LLM-TTS 構造的12大盲点 & 12カード24モード `-19.0 dBFS` 実聴反証スタジオ**: [`concepts/core/README.md`](concepts/core/README.md) / [`concepts/core/index.html`](concepts/core/index.html)
> - **ワンコマンド全検証（憲法ガード + 自律台帳検証 + 全単体テスト + Stage 1–8）**: `npm run core:all` ／ **無人探索サイクル実行**: `npm run autopilot -- --explore 2 --commit`

> **Bring your ears. Bring your curiosity.**<br>
> **Being human is optional.**
>
> 耳と好奇心を持ってきてください。<br>
> ヒトであることは任意です。

## TTS-LABO · Lightweight Japanese TTS / 軽量日本語音声合成

**How much of a voice can we leave out before you hear the difference?**<br>
声の情報をどこまで省けるか。耳がその違いに気づくのは、どんな瞬間か。

We build non-neural text-to-speech (TTS) tools for local, resource-constrained devices.
Our zero-dependency JavaScript engine uses parametric speech synthesis to turn Japanese kana into 48 kHz audio without recorded voice samples or trained model weights.

- **Try in browser (GitHub Pages)**: [Astra Solo 02 Rust Wasm Player & Zero-FFT Workbench](https://poidowl.github.io/TTS-LABO/) / [Haruko & Koharu Voice Studio](https://poidowl.github.io/TTS-LABO/haruko_voice_studio.html)

Try the lab's listening test phrase from the repository root with Node.js 18+.
The first command makes a voice. The second flags sudden bursts of high-frequency energy.

```sh
node cli.mjs -e haruko "あした、すきなけしきをみにいこう。" -o hello.wav
node cli.mjs --mimi hello.wav
```

Listen to the **し** in **あした**. Does the breath sound natural? A MIMI pass means the detector found no bursts above its thresholds. Your ears may still catch something.

### Explore the research / 研究の入口

- **Speech coding and voice conversion** — [The `.koe` speech codec](concepts/koe/README.md) stores 52 bytes per 10 ms frame in KOE1. [koe-meta](concepts/koe-meta/README.md) lets you describe how voice parameters change before rendering.
- **Vocoder comparison** — [Reproduce the blind WAV → parameters → WAV experiment](concepts/astra/wtw-duel/README.md) with your own recording. Compare the original, WORLD and two KOE1 implementations. This tests resynthesis on a single clip. The experiment has separate dependencies.
- **Computational phonetics and psychoacoustics** — [MIMI](src/mimi_audit.mjs) locates short bursts. [Link](src/cross_band_link.mjs) measures how closely low and high frequencies rise and fall together. Use them to pick moments for listening.
- **Prior art and citation** — Browse the [research timeline](TREASURES.md), read the [defensive publication](DEFENSIVE_PUBLICATION.md) or [cite the software](CITATION.cff). Include the commit you tested.

日本語で読むなら、[声の記録と再生](concepts/koe/README.md)・[先行研究の年表](TREASURES.md)・[防衛公開と技術開示](DEFENSIVE_PUBLICATION.md)へ。下にはラボの方針と各ツールの使い方があります。

---

**[研究案内 / Research map](concepts/astra/RESEARCH.md)** · 形式の見分け方、実験の入口、検証済みの範囲 / Formats, tests and evidence

> **ラボの基本方針：まず道具をつくり、その道具で声を見る**
> ラボで集めるのは「声の数値化」と「そのための道具」。
>
> 1. 声をいじる前に、見たいものを測る道具をつくる（依存ゼロ・純JS）。
> 2. 新しい道具は、まず理想に近いサンプルにかけて、物差しとして効くか確かめる。
> 3. それから試験中のTTSにかけ、理想に近いサンプルの幅からはみ出た所を「至らん所の候補」として挙げる。
> 4. 道具の癖や測れへんもの（例：粗い音程の刻み、サンプリングレートの影響）は一緒に書いておく。
> 5. 数字は候補を絞るだけ。最後に決めるのは P の耳。

**Zero-Dependency Pure JavaScript Speech Synthesis: Zero-Base 48 kHz Haruko / Koharu v1.3.1 (Sober Consonant-Assist + >3.3 kHz Upper-Tract Vowels + 1ms Japanese Consonants), Anti-Drunk Vowel Sobriety Falsifier, Pure-JS Flight 28-Band SVD Meter, Link 01, MIMI 0.1 & Air-Caress 1D**

外部依存ゼロ（`dependencies: {}`）・録音データ／ニューラル重みゼロ（`0 KB`）・完全時間領域合成で、**ゼロベース 48 kHz 澄み声エンジン「春子 (`haruko`) ／ 小春 (`koharu`)」v1.3.1（シラフ単母音芯厳守 × 子音アシスト ＆ `> 3.3 kHz` 高次声道共鳴）**、および純 JS 物差し群（**`Flight` 28帯域母音SVDメータ＋シラフ度（咽頭ホンク・ろれつ反証）**・**`Link 01` 帯域同期**・**`MIMI 0.1` 境目異音**・**`空気を撫でる度 1D`**・**`差分の鏡`**）を統合した研究ワークベンチです。

## Carbon ブランチの新設・シラフ度反証・子音アシスト機能 (`v0.4.1-carbon`)

1. **純 JS 版 `Flight` 28帯域母音 SVD 物差し ＋ Anti-Drunk シラフ度反証（`src/vowel_svd_flight.mjs` / `--flight` / `--sobriety` / `--flight-corpus`）**
   - 同僚 Astra 研究員の `concepts/astra/flight/study.py` & `analysis.py`（連続声門位相ワープ 4周期 `1024`点 Hann 倍音抽出＋ヤコビ固有値 SVD＋`weight(h)` 2方向分散寄与率＋`KOE1` バイナリ直接解析）を依存ゼロ純 JS で完全実装。
   - **2重の Anti-Goodhart 防御（基本方針 #4 & #5）**:
     1. **ランダムノイズ水増し遮断**: `0.78 * F0` 倍音リフタリング＋連続有声 `20 ms` レイリースペックル除去を施した **`tractSvd90`** により、高域ノイズを `+7 dB` 盛っても軸数が水増しされないことを検証。
     2. **「酒でべろんべろんのクレヨンしんちゃん」反証メータ（`measureVowelSobriety`）**: `F1/F2` 母音同定帯域（`354–2307 Hz`）に狭帯域ピーキングフィルタや拍内揺らしを入れて無理やり SVD 軸数を稼ぐ Goodhart 罠を耳と数値で撃墜。母音定常プラトー速度 `plateauDriftDb <= 0.58 dB` と咽頭櫛形曲率 `pharyngealCombDb <= 2.04 dB` で、ろれつ崩壊と咽頭ホンク声を自動棄却します。
2. **ゼロベース 48 kHz クリアハイブリッド発声エンジン「春子 / 小春」v1.3.1（`src/engines/haruko.mjs`）**
   - **v1.3.1 シラフ子音アシスト＆高次声道共鳴（`vowelRichness` / `--vowel-richness`、既定 `1.0`、`0.0` で従来4軸モードとワンタップ比較）**:
     - 日本語単母音の命である `F1/F2` コア（`350–2500 Hz`）の揺れを従来比 `1.04 dB` 以内の完全シラフ（`"あああああ"` コア標準偏差 `1.26 dB`）に保ったまま、Astra の子音研究（`Talk MC`）を母音側から4点でアシスト：
       1. **子音閉鎖前 `22 ms` の先取りローカス閉じ遷移**（撥音 `ん` の後続子音別 `F2` 同化を含む。母音中央7割は微動だにせず境界だけ子音の場所を予告）。
       2. **Hombert-Ohala 清濁固有マイクロ F0（`±0.32 st`、`22 ms` 減衰）** による清音 `/p,t,k,s/` と濁音 `/b,d,g,z/` の立ち上がりコントラスト補助。
       3. **実鼻音（`ん`・マ行・ナ行）隣接 `35 ms` 限定の微小軟口蓋タッチ（最大 `2.2 dB`、純口音では `0.0 dB`）＋アクセント頂点の `B1/B2` 先鋭化（`-16%`）**。
       4. **`> 3.3 kHz` 限定の立体高次声道空間**（`3.42 kHz` 喉頭リング、Dang & Honda 梨状陥凹ノッチ `4.28–5.22 kHz`、前舌・口唇開度連動の高次定在波 `F6/F7` `6.2–8.3 kHz` ＆ Flanagan 口唇ピストン放射）。`F1/F2` を一切汚さずに `Flight` 8文声道軸数 `tractSvd90` を **`4 → 5` 軸（全8文 `SOBER_CRISP` 合格）** へ拡張。
   - **v1.2 日本語子音 1000 Hz（1 ms）調音イベント・アーキテクチャ（`consonantClarity` / `--cons-clarity`）**: 口腔完全閉鎖ゲート `oralOpen`、頬透過ボイスバー、破裂バースト＋無声 VOT 声道気息、2腔障害物ジェット歯擦音（`/s/` vs `/sh/`）、ラ行 `18 ms` 舌先タップ。
3. **純 JS 移植版 `MIMI 0.1` 突発高域（`> 3 kHz` / `5 ms`）異音検出器（`src/mimi_audit.mjs` / `--mimi`）**
4. **純 JS 移植版 `Link 01` 帯域間包絡同期メータ（`src/cross_band_link.mjs` / `--link`）**
5. **零FFT 1次元「空気を撫でる度 vs 電気で叩く度」物差し（`src/air_caress.mjs` / `--caress`）**
6. **発掘宝物図鑑 & 先人到達年表（[`TREASURES.md`](./TREASURES.md)）**

## ブラウザで試す（GitHub Pages / オフライン単一 HTML）

- **[Astra Solo 02 (Rust Wasm) プレーヤー ＆ 零FFT 計測ワークベンチ（ブラウザで開く）](https://poidowl.github.io/TTS-LABO/)**（ソース: [`index.html`](index.html) / `npm run build:studio` で再生成）
- **[春子 / 小春 v1.3.1 音声スタジオ（ブラウザで開く）](https://poidowl.github.io/TTS-LABO/haruko_voice_studio.html)**（ソース: [`haruko_voice_studio.html`](haruko_voice_studio.html)）

## CLI 使い方（Node.js 18+・外部パッケージ不要）

```bash
# 単体・統合テスト実行（全テストスイート）
npm test

# ゼロベース 48 kHz「春子」／「小春」v1.3.1 で音声合成
node cli.mjs -e haruko "おはよう、あすとらだよ。ねえ、わたしのこえ、きこえる？" -o out_haruko_v131.wav

# Flight 28帯域母音SVD ＋ シラフ度（咽頭ホンク・ろれつ反証）検査
node cli.mjs --flight out_haruko_v131.wav
node cli.mjs --sobriety out_haruko_v131.wav
node cli.mjs --flight-corpus -e haruko

# MIMI 0.1 高域突発異音検査 / Link 01 帯域同期 / Air-Caress 1D 検査
node cli.mjs --mimi out_haruko_v131.wav
node cli.mjs --link out_haruko_v131.wav
node cli.mjs --caress out_haruko_v131.wav
```

## Grok / 声を出す入口

`node grok.mjs` は、このリポジトリにある声を選んで WAV にします。春子ファミリーは `src/engines/haruko.mjs`、Astra はコミット済みの Solo 02 Wasm（かな → モーラ → KOE1 → 24 kHz WAV）です。

```sh
node grok.mjs -e haruko "あした、すきなけしきをみにいこう。" -o hello.wav
node grok.mjs -e solo02 "あした、すきなけしきをみにいこう。" -o hello_astra.wav
node grok.mjs --list
```

選べるエンジン:

- `haruko` `koharu` `sayo` `tsuya_neon` `tsuya_deep` `tsuya_fresh` — 48 kHz 春子ファミリー
- `solo02`（別名 `astra`、`astra-solo02`）— Astra Solo 02 Wasm、24 kHz

`-o` を省くと `grok.wav` に書きます。Solo 02 の速度は `--rate`（0.65〜1.6）。春子側の話速は `--tempo`。Solo 02 はかな読みです。春子の辞書 `normalizeJapaneseToHiragana` にある語（今日、春子、空、…）はかなにしてから Wasm に渡します。辞書にない漢字は読みをかなで渡してください。

`node cli.mjs -e solo02` も同じ Solo 02 関数です。`node cli.mjs -e astra` は JS の KUDA プリセットのままです。

## ライセンス

MIT License (`LICENSE`) — 外部音源データ・学習重み非同梱・100% 純粋 JavaScript 実装。
