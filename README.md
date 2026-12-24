# TTS研究所 (`tts-lab` v0.2.0)

**[研究案内 / Research map](concepts/astra/RESEARCH.md)** · 形式の見分け方、実験の入口、検証済みの範囲 / Formats, tests and evidence

**[Genesis 声の歩き方](concepts/genesis/fluency/README.md)** · 同じ長さで響きの移り方を変える。日英40文で、譜面の実効次元と実際に鳴った声を比較。

**[Kokoro 返事を待つ声](concepts/genesis/kokoro/README.md)** · 同じ「おかえり」から、相手の返事の履歴だけで、もう一度呼ぶかどうかが変わる。

**[Genesis ひとこと、四つの場面](concepts/genesis/expression/README.md)** · 同じ「おかえり」と “Welcome home.” に日英共通の演出を付ける。二つの場面を混ぜて一人の声で話せる。

**[Astra · Genesis — 配信音を分解し、譜面だけで再合成する](concepts/astra/GENESIS.md)** · AKINA × Neon の7系統と、基音を推定しない FS01 を同じ時刻で聴き比べる。

> **ラボの基本方針：まず道具をつくり、その道具で声を見る**
> ラボで集めるのは「声の数値化」と「そのための道具」。
>
> 1. 声をいじる前に、見たいものを測る道具をつくる（依存ゼロ・純JS）。
> 2. 新しい道具は、まず理想に近いサンプルにかけて、物差しとして効くか確かめる。
> 3. それから試験中のTTSにかけ、理想に近いサンプルの幅からはみ出た所を「至らん所の候補」として挙げる。
> 4. 道具の癖や測れへんもの（例：粗い音程の刻み、サンプリングレートの影響）は一緒に書いておく。
> 5. 数字は候補を絞るだけ。最後に決めるのは P の耳。

**Zero-Dependency Pure JavaScript Speech Synthesis & Zero-FFT Differential Mirror Lab**

外部依存ゼロ（`dependencies: {}`）・完全時間領域（Zero-FFT）で、音声合成エンジンの開発・比較と「評価軸そのものの誤爆監査（差分の鏡）」を一体化した研究ワークベンチです。

## 主な機能

1. **差分の鏡（理想参照棚 vs 実験候補棚 識別力・連結不変性オーディット）**
   - ローカルの理想参照 WAV 群（VOICEVOX 出力や実音声など、リポジトリ非同梱のまま `--ideal-dir` またはブラウザへのドラッグ＆ドロップで読込）と実験合成音声群を同時に計測。
   - **真の欠陥候補軸（`TRUE_DISCRIMINATOR`: 理想棚 0% かつ 候補棚 >0%）** と **誤爆・識別不能軸（`IDEAL_FP` / `NON_DISCRIMINATING`: Goodhart 防止ゲート）** を自動分離し、GitHub Issue にそのまま貼れる Markdown 表を出力。
   - `L1` / `L2` / `L1 + 0.3s + L2` の **無音越え連結不変性テスト**（ポーズ越えで語尾余韻計測が前の文へ飛ばないか）を自動検証。
2. **零FFT 3層対数ラグ `(t × τ)` RGB 骨格顕微鏡（`0.25 ms` 〜 `760 ms`）**
   - **Tier 1 (`0.25–2.2 ms`)**: 2パス O(1) 累積和差分による声道共鳴骨格（F1/F2/F3・声道長 VTL、裏声オッサン偽装の看破）。
   - **Tier 2 (`2.2–16.0 ms`)**: 基本周期リボン $T_0(t)$ と時間反転声門閉鎖非対称 `R`。
   - **Tier 3 (`16.0–760 ms`)**: モーラ間母音再帰アーチ・子音乱流 `B`・閉鎖無音。
   - `ΔLag(Candidate − Ideal)` 残差プロファイルおよびクリック位置の `25 ms` サブ周期 1D 生波形重ね合わせ表示。
3. **88.2 kHz 1D 波形手術台（キメラ初号機 `Chimera-01` + 親3エンジン内蔵）**
   - `Chimera-01`（Hikkoshi × Tokiko-Astra × Kusanagi 融合）、`Tokiko-Astra`、`Hikkoshi`、`Kusanagi`、およびライセンスクリーンな生体音響参照モデル `BioRef` を内蔵。

## CLI 使い方（Node.js 18+・外部パッケージ不要）

```bash
# 単体・統合テスト実行
npm test

# ローカルの理想WAVフォルダを基準にした識別力＆連結不変性オーディット（Issue用Markdown出力）
node cli.mjs --audit --ideal-dir /path/to/local_ideal_wavs --markdown

# 任意のWAVの零FFT 3層対数ラグ (0.25-760ms) RGB PNG 書き出し
node cli.mjs --lag-png sample.wav -o sample_lag_rgb.png

# 単一WAVの10軸生理プロファイル＋差分の鏡検査（C1–C6 / T1–T25 の 31 軸）
node cli.mjs --inspect sample.wav

# キメラ初号機で音声合成
node cli.mjs -e chimera "こんにちは、きょうもかわいくしゃべるよ。" -o out.wav

# GitHub Pages / ローカル単一HTMLワークベンチ (index.html) の再ビルド
npm run build:studio
```

## 差分の鏡の追加軸（T11〜T25）と yata 風の名前（提案）

- `src/mirror_audit.mjs` の `evaluateMirror16`（関数名は旧称のまま）は、コア C1–C6 と T1–T25 の計 31 軸を評価します。T11〜T25 は後から足した 15 本の診断軸で、閾値は理想参照棚のサンプルで較正しています。ただし軸によっては理想棚でも鳴るので、`--audit` の「誤爆・識別不能軸」欄で必ず確かめてください。軸の発火は「至らん所の候補」であって合否ではありません。
- `src/yata_ear_bridge.mjs` は、この T11〜T25 を yata の診断軸の形（`F79`〜`F93`、`diagnostic_only`）に付け替えて返す変換層です。**この F79〜F93 は tts-lab 側の提案で、yata には存在しません。** yata を import も呼び出しもしません。
- CLI の `--inspect` の表示文言「16」は旧称のままで、実際は上記 31 軸を評価します。

## ライセンス

MIT License (`LICENSE`) — 外部音源データ非同梱・純粋 JavaScript 実装。
