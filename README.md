# TTS研究所 (`tts-lab` `v0.3.0-carbon` / Carbon Branch)

> **ラボの基本方針：まず道具をつくり、その道具で声を見る**
> ラボで集めるのは「声の数値化」と「そのための道具」。
>
> 1. 声をいじる前に、見たいものを測る道具をつくる（依存ゼロ・純JS）。
> 2. 新しい道具は、まず理想に近いサンプルにかけて、物差しとして効くか確かめる。
> 3. それから試験中のTTSにかけ、理想に近いサンプルの幅からはみ出た所を「至らん所の候補」として挙げる。
> 4. 道具の癖や測れへんもの（例：粗い音程の刻み、サンプリングレートの影響）は一緒に書いておく。
> 5. 数字は候補を絞るだけ。最後に決めるのは P の耳。

**Zero-Dependency Pure JavaScript Speech Synthesis: Zero-Base 48 kHz Haruko / Koharu Clear Hybrid Engine, Air-Caress 1D Meter & Differential Mirror Lab**

外部依存ゼロ（`dependencies: {}`）・録音データ／ニューラル重みゼロ（`0 KB`）・完全時間領域合成で、**ゼロベース設計の 48 kHz 澄み声エンジン「春子 (`haruko`) ／ 小春 (`koharu`)」**、**「空気を撫でる度 1D メータ」**、および **「差分の鏡（31軸誤爆監査）」** を統合した研究ワークベンチです。

> **設計ノート（ホワイトノイズ引き算結晶化路線の破棄理由）**:
> 単一ホワイトノイズ再循環（位相リング結晶化）路線は、中低域（`< 2 kHz`）に残留する確率的揺らぎが「マイクに口が極端に近い近接吹かれノイズ／異音」として耳に障ることが判明したため破棄。50 cm の自然な会話距離では `< 2 kHz` の流体乱流は減衰し切り、純粋な層流声門圧力波と高域の繊細なシルク空気だけが届く物理原理に基づき、`haruko.mjs` をゼロベースで構築しました。

## Carbon ブランチの新設機能

1. **ゼロベース 48 kHz クリアハイブリッド発声エンジン「春子 / 小春」（`src/engines/haruko.mjs` / `-e haruko|koharu`）**
   - **近接マイク異音ゼロ（8次 Linkwitz-Riley `-48 dB/oct` Crystal-to-Silk クロスオーバ）**: `silkFreq`（春子 `2260 Hz` / 小春 `1820 Hz`）未満の母音コア帯域から確率的ノイズを `-48 dB/oct` で完全遮断（`HNR_0-1.5k ≈ 20 dB`、`HNR_native ≈ 21 dB`）。
   - **面積ゼロ厳密解 Fant (1985) LF 声門微分テーブル ＋ 2段無損失オールパス位相分散**: `Rd ∈ [0.55..2.15]` のゼロDCネット流量 LF 波形を厳密数値解で生成し、Schroeder オールパス分散で金属クリックロックを解消。
   - **位相整合 Klatt 並列補償声道（`F1..F5`）＋ 動的声門内転（Adduction Bloom）**: 頭部共鳴寄りの柔らかい `F1` 配置（`~368 Hz`）で `H1`（`300 Hz`）を自然に共鳴させつつ、`F1` 通過後の位相反転に合わせた `(-p2 + p3 - p4 + p5)` 補償共振器で倍音とシルク空気に同じ母音口形を与えます。
   - **Edge-Only Dogma（入り 30 ms / 抜き 40 ms）**: 母音中心は澄み切った安定周期（ジッタ `~0.78%`、シマー `~0.42 dB`）を保ち、声の立ち上がりと語尾エッジだけに生体の微細な緩みを与えます。
2. **零FFT 1次元「空気を撫でる度 vs 電気で叩く度」物差し（`src/air_caress.mjs` / `--caress`）**
   - 48 kHz 基準クロック上の 1D 時間微分だけで躍度比 `jerkToVelRatio` $|d^3p/dt^3|_{\text{P99.5}} / \|dp/dt\|_2$、曲率比 `accelToVelRatio`、蝸牛高域クリック波高率 `cochlearClickCrest`、ポーズ床 `pauseFloorRelDb` を計測。

## 既存の基盤機能（Astra 系譜）

1. **差分の鏡（理想参照棚 vs 実験候補棚 識別力・連結不変性オーディット、`src/mirror_audit.mjs`）**
2. **零FFT 3層対数ラグ `(t × τ)` RGB 骨格顕微鏡（`0.25 ms` 〜 `760 ms`、`src/lag_rgb.mjs`）**
3. **7領域・77指標アナライザ（`tools/voice-metrics-77/`）** ＆ **`concepts/{koe, koe-meta, koe-script}`**

## CLI 使い方（Node.js 18+・外部パッケージ不要）

```bash
# 単体・統合テスト実行（春子・小春テストスイート含む）
npm test

# ゼロベース 48 kHz「春子」／「小春」で音声合成
node cli.mjs -e haruko "こんにちは、きょうもかわいくしゃべるよ。" -o out_haruko.wav
node cli.mjs -e koharu "いつまでも聞いていたい、空気を撫でる声。" -o out_koharu.wav

# 単一 WAV の零FFT「空気を撫でる度」検査
node cli.mjs --caress out_haruko.wav

# 全エンジン横断ベンチマーク / 差分の鏡オーディット
node cli.mjs --bench
node cli.mjs --audit --markdown
```

## ライセンス

MIT License (`LICENSE`) — 外部音源データ・学習重み非同梱・100% 純粋 JavaScript 実装。
