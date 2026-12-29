# Genesis 漫才コンビ遠征 — `Mac × PC` 声帯刷新と5漫才考素の盲目発見

> Branch: `carbon/manzai-duo-genesis` (research-only; zero edits to production directories or `Nice_boat_period`)
> Reference: `Nice_boat_period` `origin/minimal` (`4f8724a`, 2026-12-16) / `TTS-LABO` `on_air/sparkless.cjs` (132 B `FS01` × 48 kHz)

---

## 0. 背景と旧世代診断（2026-12-16 時点の据え置き問題）

`Nice_boat_period` の右カラム `司会` が Genesis（132B `FS01` / `DM02` / 31-DOF リー群 `VesselOp`）へ昇格した一方、大阪漫才コンビ **Mac（まる3ぬくみ / `maru3`）** と **PC（ロボアンカ / `robo`）** は 2026-12-16 の `4f8724a` から以下の3点で据え置かれていた。

1. **旧式 52B `KOE1` 3プロファイル表**: 声道演算子を持たず、音色差が平板（`D0` 胸声比分離 `1.319 dB`）。
2. **キーワード決め打ち演出**: `solo.rs` / `astra_fit.rs` の語句表依存により、「なんでやねん」「そうそう」等を含まない未知の台詞では分類が崩れる（`D2`: 語句レス未知6文で `2/6`）。
3. **会話力学の欠落**: 負の間（食い気味オーバーラップ）、正の間（とぼけ・溜息の沈黙）、および1発話内部での二相反転（ノリツッコミ）の機構がなかった。

本研究は **(I) Genesis 声帯刷新** と **(II) 盲目2ターン6領域観測による5漫才考素の蒸留** を統合し、人間録音 **0秒・0 B** のまま 48 kHz `Sparkless v2` で全検証を通した記録である。

---

## 1. Part I — Genesis 声帯刷新（[`manzai_duo_throat.mjs`](file:///home/antigravity/poidowl/TTS-LABO/concepts/genesis/cognition/manzai_duo_throat.mjs)）

### 1.1 プライバシー監査済み 31-DOF `VesselOp` 声道

| 席 | 役割 / 口形ID | 声道サイズ | DOF | プライバシー監査 | F0 中央値 | スペクトル重心 (`log2`) | 胸声比 | `MIMI SOLO` |
|---|---|---:|---:|---|---:|---:|---:|---:|
| **Mac** | 大阪テノール / `maru3` | `579 B` | 31 | `true` (0 B audio) | **`246.44 Hz`** | `-0.895` | `21.078 dB` | **`0`** |
| **PC** | ベルベットバリトン / `robo` | `594 B` | 31 | `true` (0 B audio) | **`158.51 Hz`** | `-1.427` | `27.463 dB` | **`0`** |

- リー群距離: **`9.57029`**
- 音色（胸声比）分離: Genesis **`6.386 dB`** vs `D0` 平坦喉 **`1.319 dB`**

### 1.2 `132B FS01` vs `8B DM02` 定量比較（PC バリトン）

同じ PC バリトン発話（要求 F0 中央値 **`158.353 Hz`**）を両形式で符号化した場合:

| 形式 | 1行あたり | クランプフレーム | 実測 F0 中央値 | 歪み |
|---|---:|---:|---:|---:|
| **`FS01`** | `132 B` | **`0`** (unclamped) | **`158.353 Hz`** | **`0.000 st`** |
| `DM02` | `8 B` | `258` frames | `215.000 Hz` | `+5.294 st` |

低域バリトンをそのまま保つには、`8 B DM02` の `215 Hz` 下限クランプを避け **`132 B FS01`** が必須であることを数値で確定した。

### 1.3 京阪式（大阪・関西）狭母音有声化保持

`keihanVoicing: true`（関西の狭母音無声化抑止）と東京式 `variants: true` の比較:

- 京阪式 ON: 有声核比 **`1.00000`**（無声化 **`0`**）
- 東京式 ON: 有声核比 `0.94118`（無声化 `1`）

### 1.4 MIMI 0.1「70 ms 両側孤立母音定理」と早口耐性

`src/mimi_audit.mjs` の `SOLO` 規則は、`>3 kHz` の5 ms フレームを前後 10 ms オフセットした左右 40 ms の `median8` 窓と比較する。高話速時や読点直後で、**前後いずれかが休止・無音・閉鎖子音・鼻音 `N` に挟まれた口腔母音（非 `N`）** が `60 ms` 以下に圧縮されると、両側の 40 ms 窓が低エネルギー領域へ落ちて境界 `SOLO` を誤検出する。

実際、`skit_buddha_finger` Turn 1（`ほんで、おんそも、...`）では読点 `、` 直後かつ鼻音 `ん` 直前の裸母音「お」が `60 ms`（`frames 44..50`）となり、`violationDb: 0`（閾値超過 `0.01 dB`）の `SOLO = 1` が `470..475 ms` に発生した。[`ensureMimiSafeNucleusFloor`](file:///home/antigravity/poidowl/TTS-LABO/concepts/genesis/cognition/manzai_duo_throat.mjs#L480-L522) の左側条件を休止・無音・非母音・鼻音 `N` 直後へ拡張し、**両側孤立母音に `>= 7 frames (70 ms)` の床** を与えた結果、全12台詞および全8早口スイープで **`mimiSolo = 0`** を達成した。

| 速度 | 席 | 長さ (s) | F0 中央値 (Hz) | 促音数 | `clockValid` | `peak` | `MIMI SOLO` |
|---:|---|---:|---:|---:|---|---:|---:|
| `1.00x` | PC / Mac | `3.82` / `3.82` | `157.85` / `244.65` | `4` / `4` | `true` | `0.88` | **`0` / `0`** |
| `1.15x` | PC / Mac | `3.37` / `3.37` | `158.10` / `245.18` | `4` / `4` | `true` | `0.88` | **`0` / `0`** |
| `1.35x` | PC / Mac | `2.91` / `2.91` | `157.80` / `245.77` | `4` / `4` | `true` | `0.88` | **`0` / `0`** |
| `1.55x` | PC / Mac | `2.71` / `2.71` | `158.24` / `243.79` | `4` / `4` | `true` | `0.88` | **`0` / `0`** |

### 1.5 `KKR1` 時計・4口分離・3本の48 kHz 掛け合いスキット

全ターンが `start <= consonantEnd <= centre < end <= totalHops` の整数 10 ms `KKR1` 時計を満たし、`maru3`（Mac）と `robo`（PC）のみが独立に開口（`guest = false`, `mc = false`）する。

| スキット | 長さ (s) | 旧 `D0` 長 (s) | 食い気味重複 | `KKR1` 時計 | `MIMI SOLO` |
|---|---:|---:|---|---:|---:|
| `skit_fridge_socks`（冷蔵庫の靴下） | `11.567` | `10.73` | `1` 回 (`145 ms`) | `true` | **`0`** |
| `skit_buddha_finger`（お釈迦様の指と考素） | `12.920` | — | `0` 回 (`VesselFlowOp` 有) | `true` | **`0`** |
| `skit_patent_cache`（特許許可局の爆速最適化） | `10.413` | — | `1` 回 (`153 ms`) | `true` | **`0`** |

---

## 2. Part II — 盲目2ターン6領域観測と5漫才考素（[`manzai_blind_discovery.mjs`](file:///home/antigravity/poidowl/TTS-LABO/concepts/genesis/cognition/manzai_blind_discovery.mjs)）

### 2.1 非循環コーパスと盲目観測器

- **学習 `36` ペア / 保留 `18` ペア**（6行為 × 連続生理曲線 `PHYSIO_MANZAI_ACTS`、ラベルは `groundTruthVault` に封印）。
- 盲目観測器 `observeManzaiTurnPairBlind` は **生 48 kHz PCM と数値 `entryGapMs` のみ** を受け取り、6領域・24次元（`P`, `R`, `T`, `B`, `I` 計20D + 関係領域 `D_REL` 4D）を算出する。
- 1D `log(medianHz)` 2-means 盲目話者中心化（`entryGapSec` と `intraPivotFlux` は非中心化）で PC/Mac の声の高さバイアスを除去。
- `D_REL:f0SpreadSt` に **Weber-Fechner 対数幅 `log(P90 - P10 + 0.35)`** を導入し、ノリツッコミの `8..12 st` 跳躍が z-score 標準偏差を膨らませて真顔とぼけの平坦性を押し潰す問題を解消。
- `intraPivotFlux` は `[0.18, 0.90]` 内の **全 `>= 100 ms` 内部休止ディップ** を走査して最大上昇フラックスを採用し、3節構成のノリツッコミを確実に捕捉。

### 2.2 6×6 `RV` 結合行列と有効次元縮約

- 各領域の個別有効次元 `d_H`: `P = 3.3281`, `R = 2.7319`, `T = 2.9891`, `B = 2.0738`, `I = 3.1202`, `D_REL = 2.7405`（合計 `16.9836`）
- 結合実効次元: **`d_H = 9.9605`**（`d_PR = 7.6810`） vs 独立帰無 `128` シャッフル **`13.4574`**
- 結合縮約率: **`κ_couple = 0.2599`**
- 純粋 JS `Float64Array` ボトルネック AE 勾配検証: `ok = true` (**`maxRelDiff = 2.759e-8`**)、選択ボトルネック **`selectedM = 5`**
- ラベルなし 5D `k-means++` (`k = 6`): **学習純度 `1.0000` (`36/36`)**、**保留汎化 `18/18` (`100%`)**

| `RV` | `P` | `R` | `T` | `B` | `I` | `D_REL` |
|---|---:|---:|---:|---:|---:|---:|
| **`P`** | `1.0000` | `0.1450` | `0.3613` | `0.0813` | `0.0750` | **`0.3632`** |
| **`R`** | `0.1450` | `1.0000` | `0.3077` | `0.2273` | `0.1922` | `0.1948` |
| **`T`** | `0.3613` | `0.3077` | `1.0000` | `0.0909` | `0.1706` | `0.2958` |
| **`B`** | `0.0813` | `0.2273` | `0.0909` | `1.0000` | `0.1099` | `0.0825` |
| **`I`** | `0.0750` | `0.1922` | `0.1706` | `0.1099` | `1.0000` | `0.1162` |
| **`D_REL`** | **`0.3632`** | `0.1948` | `0.2958` | `0.0825` | `0.1162` | `1.0000` |

### 2.3 5つの可読三値（`{-1, 0, +1}`）漫才考素と `READABLE_MANZAI_CODES`

| 行為 | 意味 | `M_MA` | `M_CUT` | `M_RIDE` | `M_PIVOT` | `M_TERRACE` |
|---|---|---:|---:|---:|---:|---:|
| `furi_setup` | フリ（前振り） | `0` | `0` | `0` | `0` | `0` |
| `toboke_boke` | とぼけボケ（真顔ズレ） | `-1` | `0` | `-1` | `0` | `0` |
| `tatamikake_boke` | 畳みかけ（暴走ボケ） | `0` | `0` | `+1` | `0` | `+1` |
| `kuigimi_tsukkomi` | 食い気味ツッコミ（切断） | `+1` | `+1` | `0` | `0` | `0` |
| `nori_tsukkomi` | ノリツッコミ（二相反転） | `0` | `+1` | `+1` | `+1` | `0` |
| `akire_boyaki` | 呆れ・ぼやき（溜息） | `-1` | `-1` | `0` | `0` | `-1` |

盲目クラスタ差分から逆算された主要係数（`derivedFromBlindAudio: true`）: `neutralGapMs = 145`, `kuigimiGapMs = -145`, `tobokeGapMs = 241`, `deadpanGapMs = 411`, `cutLiftSt = 2.548`, `boyakiDropSt = -3.453`, `boyakiTailBreath = 0.184`, `rideLiftSt = 1.15`, `tobokePitchCompress = 0.06`, `terraceRatchetSt = 2.2`, `chestHarmonicsDb = 4.2`, `pivotCatchFrames = 13`, `pivotPhase2JumpSt = 5.562`。

### 2.4 ベースライン `D0..D3` と5考素の個別取り外し検証

| 条件 | 正解 | 備考 |
|---|---:|---|
| `D0` 旧式平坦喉 | `1 / 6` | 定数間・音色差最小 |
| `D1` Genesis 声帯のみ | `1 / 6` | 漫才考素オフ |
| `D2` キーワード判定（語句レス未知6文） | `2 / 6` | 定型句欠落で崩壊 |
| **`D3` Genesis + 5漫才考素** | **`6 / 6`** | 構造計画（語句レス）`6/6`・音響再観測 `5/6` |
| `-M_MA` | **`5 / 6` (`-1`)** | `toboke_boke -> furi_setup` / `maxGapDeltaMs = 290 ms` |
| `-M_CUT` | **`5 / 6` (`-1`)** | `nori_tsukkomi -> furi_setup` / `maxGapDeltaMs = 170 ms` |
| `-M_RIDE` | **`5 / 6` (`-1`)** | `toboke_boke -> furi_setup` / `maxGapDeltaMs = 0 ms` |
| `-M_PIVOT` | **`5 / 6` (`-1`)** | `nori_tsukkomi -> kuigimi_tsukkomi` / `maxGapDeltaMs = 0 ms` |
| `-M_TERRACE` | **`5 / 6` (`-1`)** | `tatamikake_boke -> furi_setup` / `maxGapDeltaMs = 51 ms` |
| `DROP_ALL` | `1 / 6` | 全考素除去 |
| `RESTORED_ALL` | **`6 / 6`** | **`maxAbsPcmDiff = 0`（ビット完全一致）** |

全5考素のどれを1つ抜いても確実に `6/6` から脱落し、すべてが因果的に不可欠であることが実証された。

### 2.5 未知のゼロショット合成（2件）

| 合成ID | ラベル | `(M_MA, M_CUT, M_RIDE, M_PIVOT, M_TERRACE)` | `entryGapMs` | F0 中央値 | 長さ | `MIMI SOLO` |
|---|---|---|---:|---:|---:|---:|
| `kuigimi_dosu_whisper` | 食い気味・ドス囁き | `(+1, -1, -1, 0, -1)` | `-144 ms` | `122.700 Hz` | `4.11 s` | **`0`** |
| `deadpan_delayed_tsukkomi` | 真顔・間置きツッコミ | `(-1, +1, -1, 0, 0)` | `+241 ms` | `171.917 Hz` | `2.70 s` | **`0`** |

### 2.6 事後 `YAMATO` 照合監査

| 漫才考素 | `YAMATO` 対応候補 | 判定 | 所見 |
|---|---|---|---|
| `M_MA` | `TO / MA` | `partial` | 正の間（`+360 ms` 級）は対応するが、負の時間（食い気味 `-145 ms`）の単一セルがない |
| `M_CUT` | `NE / KU` | `partial` | 鋭いツッコミと息混じりぼやきが `P, R, T, B` の4領域を横断 |
| `M_RIDE` | `TU` | `partial` | 相方同調（`+1`）と真顔遮断（`-1`）は捉えるが、話者正規化 F0 追従までは表さない |
| `M_PIVOT` | （該当なし） | **`unnamed_in_yamato`** | 1発話内部の二相反転（ノリ → 捕捉 → ツッコミ）に対応する単一座標が存在しない |
| `M_TERRACE` | `SI / TA` | `falsified_as_single_axis` | 京阪テラスは F0 圧縮 + 節間短縮 + 段階上昇の複合操作が必須 |

---

## 3. `Nice_boat_period` への差し替え契約（本番反映は別作業）

本番リポジトリ（`mini_bunshinkyoku`）側を変更する際は、以下の3点をそのまま接続できる。

1. **音声パケット**: `132 B/row` `FS01`（`sr = 48000`, `hop = 480`, 24 倍音 + 36 残差帯）。PC バリトンの `158 Hz` を歪みゼロで通すため `DM02` は使わない。
2. **時間軸と口パク**: 整数 10 ms `KKR1` モーラ時計 + `mouthSpans`（`maru3` = Mac、`robo` = PC、`guest = mc = false`）。
3. **会話スケジュール**: 各ターンに符号付き `entryGapMs` を付与し、`entryGapMs < 0`（`-145..-153 ms`）のとき前ターンの尾部に 48 kHz 加算ミキシングする。

---

## 4. 再現コマンド

```bash
node concepts/genesis/cognition/cli.mjs manzai --bundle /tmp/manzai_bundle.json
node --test test/genesis_cognition_manzai.test.mjs
```
