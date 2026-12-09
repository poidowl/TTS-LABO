# `koe-rgb-lag` — FFTゼロ・1次元音声 3階層対数ラグ RGB アナライザ

> **フーリエ変換（FFT / STFT）を一度も使わず、たった1本の1次元時間波形 $x(t)$ と「$\tau$ ミリ秒前の自分 $x(t-\tau)$」の関係だけで、声道の骨格（`0.25〜2.2 ms`）・声帯の音程と芯（`2.2〜16 ms`）・数モーラ前の母音記憶（`16〜760 ms`）を1枚の RGB マップに重ねて解剖するゼロ依存・純 JavaScript (ESM) 解析ツール。**

外部 npm パッケージ **ゼロ**・ネイティブアドオン **ゼロ**・外部 CDN **ゼロ**。Node.js (v18+) の CLI / ESM ライブラリとしても、ブラウザで開くだけの単一 [`index.html`](./index.html)（GitHub Pages・ローカル `file://` 両対応、音声ドラッグ＆ドロップ・マイク録音・再生カーソル同期・PNG保存付き）としてもそのまま動作します。

## 何が映るのか（3つの時間階層 × RGB 3値＋音量明度）

従来の単色自己相関（コレログラム／リカレンスプロット）で抜け落ちていた **「時間の矢（声門非対称）」「無声子音・息漏れの乱流」「肺圧エネルギー収支」** を RGB と明度に割り当て、縦軸 $\tau$ を `0.25 ms`（`4,000 Hz` 相当）〜 `760 ms` の対数軸（約11.5オクターブ）に展開しています。

| チャンネル / 階層 | 1次元時間領域での定義（FFTゼロ） | 視覚的に分離される音声現象 |
| :--- | :--- | :--- |
| **R（赤）** | 1階差分歪度 `dSkew` ＋ 極性非対称比 × 閉鎖インパルス一致 × 音圧包絡 | **地声の芯・時間の矢**：声門が鋭く閉じる開母音ほど黄金色（`R+G`）に輝き、裏声ファルセットや鼻音 `/n/`、対称サイン波では `R` が抜ける |
| **G（緑）** | スケール適応1D波形ラグ相関 $\max(0, r(t,\tau))$ × 音圧包絡 | **周期・共鳴・再帰記憶**：声道共鳴リボン、基本音程メロディ、過去の同一母音との浮島アーチ |
| **B（青）** | 非周期2階差分曲率比 $\sigma_{\Delta^2 x}/\sigma_{\Delta x} \times (1 - r_{\max})$ ＋ 有声息漏れ | **破裂・摩擦・吐息**：破裂音の開放閃光、`/s/` 等の青い乱流回廊、裏声の後部声門間隙リーク |
| **漆黒 `(0,0,0)`** | 音圧包絡ゼロ（`-45 dBFS` 以下） | **完全閉鎖と無音**：`/k, t, p/` の声道密閉区間が摩擦音と明確に分離して漆黒に抜ける |
| **Tier 1 (`0.25〜2.2 ms`)** | $O(1)$ 累積和による移動平均差分（基本波 $F_0$ の自己重なりを除去） | **声道骨格層（`4,000〜450 Hz` 相当）**：音程を揃えた裏声やボイチェンでも、声道長（喉のサイズ）の違いがリボンの高さのズレとして露出 |
| **Tier 2 (`2.2〜16 ms`)** | サブサンプル補間つき広帯域波形・閉鎖スナップ相関 | **基本音程・声門層（`450〜62 Hz` 相当）**：半音あたり等間隔のメロディ曲線と平行倍周期リボン |
| **Tier 3 (`16〜760 ms`)** | 対数ビン内アンチエイリアス・サブサンプリング相関 | **リズム・母音記憶層**：数モーラ前の同じ母音との対数アーチ浮島（単調TTSでは結晶状に硬直、人声では有機的に揺らぐ） |

## 使い方

### 1. ブラウザ解析ワークベンチ（インストール不要）

[`index.html`](./index.html) をそのままブラウザで開く（またはリポジトリをプッシュして GitHub Pages を有効化する）と、手持ちの `.wav` / `.mp3` / `.ogg` ファイルのドラッグ＆ドロップ解析、マイク録音解析、再生カーソル同期試聴、R/G/B 個別チャンネル切替、PNG書き出しが使えます。

### 2. Node.js CLI（`npm install` 不要）

```bash
# 手持ちのWAVを解析し、3階層数値レポート＋24bit RGB PNG＋SVG＋JSONを出力
node cli.mjs voice.wav --png out/voice_rgb.png --svg out/voice_rgb.svg --json out/voice.json

# 2つの音声ファイル（例：改善前後、実音 vs 合成音）を3階層指標で比較
node cli.mjs before.wav --compare after.wav

# 0.25〜40ms の声道骨格・音程層だけを拡大してPNG出力
node cli.mjs voice.wav --max-tau 40 --png out/voice_skeleton.png

# 内蔵の物理参照4音声（短声道自然・長声道裏声偽装・男地声・平坦ロボ）でセルフテスト
npm run selftest

# 自動テストスイート実行
npm test
```

### 3. ESM ライブラリとして組み込む（`yata` / `tts-lab` 等との連携）

```js
import fs from "node:fs";
import { decodeWav, analyzeLagRgb, renderLagPng, formatTextReport } from "./src/index.mjs";

const { samples, sampleRate } = decodeWav(fs.readFileSync("sample.wav"));
const result = analyzeLagRgb(samples, sampleRate, { minTauMs: 0.25, maxTauMs: 760 });

console.log(formatTextReport(result, "sample.wav"));
console.log(result.summary);
// -> { medianF0Hz, cavityMedianMs, glottalCoreAsym, macroRecurrenceP90, lungDropDb, flags, ... }

fs.writeFileSync("sample_lag_rgb.png", renderLagPng(result));
```

## ライセンス

MIT License
