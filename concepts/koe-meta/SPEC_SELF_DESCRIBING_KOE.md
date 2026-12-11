# 自己記述型 `.koe` メタフォーマット仕様書 (`v0.6.0` — "フォーマットではないフォーマット")

## 1. 基本思想：出口の基底だけを固定し、声の定義権をファイル自身に返す

従来の音声・TTS フォーマットは「作成者が決めたパラメータ群」を全員に強制する固定スキーマでした。
`koe-meta v0.6.0` では、以下の **二層契約** によって `.koe` を「フォーマットではないフォーマット（自己記述型メタ形式）」として定義します。

1. **唯一の固定契約（物理フレームバッファ層）**: **`.wav ⇔ KOE1 (52 Bytes / 10 ms = 5.2 KB/s)`**
   - `f0` (2B) + `attackTilt` (1B) + `shimmer` (1B) + `voicedErb[28]` (28B) + `lowPhase[8]` (8B) + `airErb[12]` (12B)。
   - 波形テーブルを一切持たず、純 JS の声レンダラ（`renderKoeToWav`）とエンコーダ（`encodeWavToKoe`）がこの 52 B / 10 ms 空間と `.wav` を相互変換します。
2. **自由契約（自己記述オントロジー層）**: **`@axes` ＋ `@reduce`**
   - 何をもって「声の軸」とするか（眠気と照れ、フォルマント周波数 `F1..F3`、4軸生理空間 `V/H/Y/F`、空間距離と怒り、MIDI ノート番号、あるいはヘッダ無しの日本語テキストそのもの）を `.koe` ファイル自身が宣言し、`KOE1` 基底への還元式（`@reduce`）を自ら携行します。

## 2. 1つのリゾルバ（`resolveMetaKoe`）が受け付ける4つの形態

| 形態 | 判別条件 | 動作 |
| :--- | :--- | :--- |
| **1. 物理基底 `KOE1`** | 先頭マジック `"KOE1"` バイナリ、または `@bedrock: KOE1-BASE64` | 解釈ゼロでそのまま声レンダラへ直結（`.wav ⇔ KOE1 ⇔ .wav`） |
| **2. 直接音場 `.koe`** | `@axes:` と `@reduce` 内に `erb(f) = ...` を持つ | かな・CSS を一切介さず、周波数 `f` [Hz] の数式から 28帯域 ERB + 12帯域 Air を直接ラスタライズ |
| **3. 記号・韻律・楽譜 `.koe`** | `@axes:` と `@reduce` 内に `pitch`, `mora`, `voicing`, `f0` 等を持つ | 独自軸を可変 `dt` ベクターキーフレームへ還元し、声道調音フィルタ＋生理制約ソルバ経由で `KOE1` を生成 |
| **4. ヘッダゼロ `.koe`** | `@axes:` を持たないプレーンテキスト／KoeScript | `"おはよう！"` 1行だけでも有効な `.koe` として解決 |

## 3. 構文リファレンス

### 3.1 ヘッダ宣言
- `@ontology: <名前>` — この `.koe` が採用する声の世界観ラベル（任意）
- `@axes: axis1=default[min..max], axis2=default[min..max], kana`
  - 数値軸には初期値と任意のスライダ範囲 `[min..max]`、物理単位（`Hz`, `ms`, `erb`, `dB`, `st`）を付与可能。
  - `kana`, `text`, `script`, `vowel`, `tail` 等はテキスト／記号軸として扱われます。末尾に `kana` を置くと、セリフ内の読点やインライン記法 `_(150ms, air=0.4)` をクォート無しで記述できます。
- `@voice: <hikari|minato|sasayaki|okina|unit00>` — 記号・韻律モードでのベース話者（任意、既定 `hikari`）
- `@glide: 0.42` — 行間の調音グライド比率 `0.0..1.0`（任意）
- `@solver: on|off` — 5不変量生理制約ソルバの有効／無効（既定 `on`）
- `@let <変数名> = <数式>` — 共通定数・中間式の宣言

### 3.2 `@reduce { ... }` ブロックと安全純粋数式 AST（`eval` ゼロ）
`src/expr_eval.mjs` は `eval()` や `new Function()` を一切使わない決定論的 AST コンパイラです。

- **演算子**: `+`, `-`, `*`, `/`, `%`, `^`（右結合べき乗）, `<`, `<=`, `>`, `>=`, `==`, `!=`, `cond ? a : b`
- **単位リテラル**: `308Hz`, `1.2kHz`, `120ms`, `1.6erb`, `5.8dB`, `-2.5st`
- **組み込み関数**:
  - 数学・補間: `min`, `max`, `abs`, `clamp(x, lo, hi)`, `lerp(a, b, t)`, `smoothstep(e0, e1, x)`, `sin`, `cos`, `exp`, `sqrt`, `pow`, `log2`, `log10`
  - 音響・聴覚尺度:
    - `erb(fHz)` / `hz(erbVal)`: Glasberg & Moore 蝸牛 ERB レート変換
    - `bump(fHz, centerHz, widthErb, gainDb)`: ERB 空間上のガウス共鳴峰（フォルマント描画用）
    - `mtof(midiNote)`: MIDI ノート番号 → 周波数 Hz（`69 -> 440 Hz`）
- **出力ターゲット変数**:
  - **直接音場モード**: `erb(f)` (28帯域調和成分 dB), `air(f)` (12帯域息・摩擦成分 dB), `f0`, `dt`, `voicing`, `shimmer`, `attackTilt`, `gain`
  - **記号・韻律・楽譜モード**: `pitch` (または `f0`), `mora` (または `dt`), `tract`, `voicing`, `silk`, `breath`, `shimmer`, `swing`, `hari`, `vibRate`, `vibDepth`, `gain`

## 4. クリーンルーム保証
- 外部録音データ・埋め込み `.wav`・学習済み重み・他社音声クレジットは **0 Byte**。
- `node --test` 内の `Strict Clean-Room Audit` がパッケージ全ファイルを自動走査し、波形混入ゼロを検証します。
