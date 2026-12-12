# TTS研究所 (`tts-lab` `v0.3.0-carbon` / Carbon Branch)

> **ラボの基本方針：まず道具をつくり、その道具で声を見る**
> ラボで集めるのは「声の数値化」と「そのための道具」。
>
> 1. 声をいじる前に、見たいものを測る道具をつくる（依存ゼロ・純JS）。
> 2. 新しい道具は、まず理想に近いサンプルにかけて、物差しとして効くか確かめる。
> 3. それから試験中のTTSにかけ、理想に近いサンプルの幅からはみ出た所を「至らん所の候補」として挙げる。
> 4. 道具の癖や測れへんもの（例：粗い音程の刻み、サンプリングレートの影響）は一緒に書いておく。
> 5. 数字は候補を絞るだけ。最後に決めるのは P の耳。

**Zero-Dependency Pure JavaScript Speech Synthesis, Air-Caress 1D Meter & Phase-Ring White-Noise `.koe` Crystallization Lab**

外部依存ゼロ（`dependencies: {}`）・完全時間領域（Zero-FFT）で、音声合成エンジンの開発・比較と「評価軸そのものの誤爆監査（差分の鏡）」、さらに **Carbon ブランチ新設の「空気を撫でる度メータ」＆「`.koe` × 2周期位相リング単一ホワイトノイズ結晶化（引き算式電子発声）」** を統合した研究ワークベンチです。

## Carbon ブランチの新設機能

1. **零FFT 1次元「空気を撫でる度 vs 電気で叩く度」物差し（`src/air_caress.mjs` / `--caress`）**
   - 電気駆動のスピーカーや位相固定オシレータ加算が起こしやすい「空気と相談しない急加速・急停止」を、48 kHz 基準クロック上の 1D 時間微分だけで計測（`jerkToVelRatio` $|d^3p/dt^3|_{\text{P99.5}} / \|dp/dt\|_2$、曲率比 `accelToVelRatio`、蝸牛高域クリック波高率 `cochlearClickCrest`、句読点間の真空落ち `pauseFloorRelDb`）。
   - **道具の癖・限界**: 微分比はサンプリングレートに依存するため内部で 48 kHz に揃えて計測します。また近接マイクの無声破裂音（`/p, t, k/`）が多い文では躍度 P99.5 が自然に少し上がるため、同一課題文での比較を推奨します。
2. **Carbon流 `.koe` × 512スロット（2周期）位相リング単一ホワイトノイズ結晶化エンジン（`src/engines/carbon_koe.mjs`）**
   - **`sin/cos` 倍音オシレータ加算ゼロ・固定パルス波形テンプレートゼロ**: 「情報量ゼロ」の単一ホワイトノイズ 1 本だけを入力とし、ノイズをゼロにすれば出力も完全にゼロになります。乱数シード（`--seed`）を変えると、同じ `.koe` 包絡・音程に収束しながらも毎回ホワイトノイズの偶然の凹凸から新しい有機的な母音結晶波形が立ち上がります。
   - **なぜ時間遅延コムではなく「2周期位相リング（512スロット）」か**: サンプル遅延 `y[n - P(t)]` は日本語の急なピッチ移動中に過去の周期長とズレて倍音が濁りますが、1周期＝256スロットの位相座標リング上で書き込みヘッド `theta` と1周期前の読み出しヘッド `theta - 256` を分離することで、急峻なイントネーションでも読み書き衝突ゼロ・ピッチ滲みゼロのまま母音コアを結晶化します。
   - **WTW（`--wtw-carbon`）＆ 直接合成（`-e carbon`）対応**: 任意の `.wav` を `KOE1`（`52 Bytes / 10 ms`）へ変換し、単一ホワイトノイズからの引き算結晶化だけで再発声（WTW）できます。

## 既存の基盤機能（Astra 系譜）

1. **差分の鏡（理想参照棚 vs 実験候補棚 識別力・連結不変性オーディット）**
   - ローカルの理想参照 WAV 群（手元の目標音声や実音声など、リポジトリ非同梱のまま `--ideal-dir` またはブラウザへのドラッグ＆ドロップで読込）と実験合成音声群を同時に計測し、`TRUE_DISCRIMINATOR` と `IDEAL_FP`（Goodhart 防止ゲート）を分離。
   - `L1` / `L2` / `L1 + 0.3s + L2` の無音越え連結不変性テストを自動検証（`carbon` は `50ms → 50ms` で一貫 PASS）。
2. **零FFT 3層対数ラグ `(t × τ)` RGB 骨格顕微鏡（`0.25 ms` 〜 `760 ms`）**
3. **88.2 kHz 1D 波形手術台（`Carbon-Koe` + `Chimera-01` + 親3エンジン + `BioRef` 内蔵）**
4. **7領域・77指標アナライザ（`tools/voice-metrics-77/`）** ＆ **`concepts/{koe, koe-meta, koe-script}`**

## CLI 使い方（Node.js 18+・外部パッケージ不要）

```bash
# 単体・統合テスト実行（Carbon 新設スイート含む）
npm test

# Carbon流（位相リング単一ノイズ結晶化）で音声合成
node cli.mjs -e carbon "こんにちは、きょうもかわいくしゃべるよ。" -o out_carbon.wav

# 任意の WAV を .koe (52B/10ms) 経由で単一ノイズ引き算結晶化 WTW
node cli.mjs --wtw-carbon input.wav -o output_carbon_wtw.wav --polish 0.25

# 単一 WAV の零FFT「空気を撫でる度」検査
node cli.mjs --caress output_carbon_wtw.wav

# 差分の鏡 識別力＆連結不変性オーディット（Issue用Markdown出力）
node cli.mjs --audit --markdown

# 任意のWAVの零FFT 3層対数ラグ (0.25-760ms) RGB PNG 書き出し
node cli.mjs --lag-png sample.wav -o sample_lag_rgb.png
```

## 差分の鏡の追加軸（T11〜T25）と yata 風の名前（提案）

- `src/mirror_audit.mjs` の `evaluateMirror16`（関数名は旧称のまま）は、コア C1–C6 と T1–T25 の計 31 軸を評価します。軸の発火は「至らん所の候補」であって合否ではありません。
- `src/yata_ear_bridge.mjs` は T11〜T25 を yata の診断軸の形（`F79`〜`F93`、`diagnostic_only`）に付け替えて返す変換層です。**この F79〜F93 は tts-lab 側の提案で、yata には存在しません。** yata を import も呼び出しもしません。

## ライセンス

MIT License (`LICENSE`) — 外部音源データ非同梱・純粋 JavaScript 実装。
