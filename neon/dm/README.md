# `neon/dm/` — DM01 カウントダウン再起動 (`DM10` → `DM06` / True-`demon` ベルベットシルク再校正版)

**「DM は二度と直接波形を鳴らさない。」**

旧 `DM02`（`dm02_body_codec.mjs` 3,036行・7系統IIR＋OLA乱数合成）と現行 `fs01_vocalizer.mjs` の事後パッチ・`speech.mjs` の安全ダンパーを廃し、**三段直交分離**で `DM10` → `DM06` を構築。混入サンプル（`TalkV1`, 371 Hz）ではなく **本物の `demon`（`demon-54.9s.wav`, 48 kHz, `F0 ≈ 287 Hz`, `HNR ≈ 20 dB`, `PEACOCK silk=0.96, intimacy=0.71`）** の音響物理を基準に **`DM09` → `DM06` を全面再校正**しました（リポジトリ内生音声 0 Byte・声紋監査 100% 通過）。

```text
Text / IPA Segments (o+u -> oː assimilation, clean AP phrasing, 0 st = 220 Hz)
  └─▶ Continuous ODEs (Eq. 4.1–4.3, dt = 1 ms, causal, smooth Titze phonation threshold)
        └─▶ DM (12 B / 10 ms = 9.6 kbps, speaker-neutral lambda = 1.0)  <──▶ .akina (bit-exact)
              └─▶ Phi_canon (Pole-Zero Formants + 3.5-4.7 kHz Silk Ring + Piriform/Epilaryngeal Zeros)
                    └─▶ VesselOp (damper-free exact-invertible 31-DOF Lie group, 7 speakers)
                          └─▶ FS01 / 132 B (Harmonic-to-Silk Crossover + Rel MinPhase + LF H1–H3 + Schroeder H4–H24)
                                └─▶ Unmodified Sparkless v2 ──▶ 48 kHz PCM
```

## True-`demon`（ベルベットシルク）再校正の 6 つの物理ブレイクスルー

1. **有声ハーモニック→シルク息クロスオーバー（[`fs01.mjs`](./fs01.mjs) `makeAperiodicShare`）**: `AP_HZ` 第1区間（`0–3 kHz`）の線形補間による低域ノイズ漏れを物理ゲート（`< 1.5 kHz` は純粋倍音 `0.005` 床 → `1.5–4.4 kHz` で滑らかに口腔整形シルク息へ移行）で根治。`partitionFramePower` と `projectFs01_132` が同一関数を共有するため FS01 エネルギー保存誤差 `< 1e-12` を厳密維持しつつ、`HNR ≈ 21–23 dB`・`PEACOCK silk = 0.98–1.00, intimacy = 0.80–0.82` を実現。
2. **連続 Titze 発声閉鎖効率（[`canon_map.mjs`](./canon_map.mjs) `closureEff = clamp((0.9 - oq)/0.65, 0, 1)`）＋ `makeRest` 二重外転バグ修正**: 語尾の `voiced: 1→0` で起きていた `-14.4 dB` 断崖をゼロ化し、疑問文上昇語尾（`「とどいてる？」`）を含め **全7話者・短文/長文 14/14 本で `F5_ABRUPT_TAIL = false`（Core-6 = 0/6）** を達成。
3. **極零フォルマント対＋喉頭上（`7.2 kHz`）反共振ゼロ＋粘性口唇ロールオフ（`9.2 kHz`, `weight = 1`）**: 5極カスケードの `-51 dB/oct` 絶壁と 11 kHz 砂嵐ジャークを同時解消。対 本物 `demon-54.9s.wav` の **`H1..H12` MAE は `20.78 dB → 3.79 dB`**、**20-ERB 包絡 MAE は `29.21 dB → 3.99 dB`**（`276–7,872 Hz` の主可聴15帯域は中央値誤差 `1.3 dB`、`F0 = 285.7 Hz` vs 実音 `287.4 Hz`）。
4. **相対最小位相（`phi - h*phiH1`）＋ LF `H1..H3` 非対称＋ `H4..H24` Schroeder 2次分散**: [`fs01.mjs`](./fs01.mjs) で `LAG-RGB asym = 0.41–0.86`（健康な声門非対称）と `F65 = N`（位相粒立ちゼロ）を両立。
5. **日本語音韻・韻律の本格改善（[`planner.mjs`](./planner.mjs)）**: `/o/ + う → /oː/` 長音同化（`おはよう → おはよー`、`きょうも → きょーも`）、`と` の誤分割防止（`ちゃんと | とどいてる`）、軽快な渡り音（`y 28 ms / w 32 ms / r 26 ms`）、中立 `0 st = 220 Hz` センタリング、躍動ある音節呼吸圧レンジ。
6. **ゼロ依存・超クリーン骨格維持**: コア4ファイル（`format12.mjs`, `dynamics.mjs`, `canon_map.mjs`, `fs01.mjs`）の浮動小数密度は **`103個 / 904行 = 11.39 / 100行`**（上限 `12.00` 以下）、禁止絆創膏シンボル `0`、リポジトリ内音声ファイル `0 Byte`。

## カウントダウン反証ゲート（`test/dm_revival.test.mjs` 6/6 PASS）

| 称号 | モジュール | 実測結果 |
| :---: | :--- | :--- |
| **`DM10`** | [`format12.mjs`](./format12.mjs) / [`fs01.mjs`](./fs01.mjs) | **PASS** — `9.60 kbps`、`.akina` bit-exact 往復、FS01 保存誤差 `< 1e-12`、厳密 `t+2` 因果差分 `0` |
| **`DM09`** | [`dynamics.mjs`](./dynamics.mjs) (Eq. 4.1) | **PASS** — 非対称 `18 ms / 68 ms` 呼吸圧・$O_q$ 連続外転・因果 OU 微揺れ、`hi < mid < low` 自動シャットオフ、クリックゼロ |
| **`DM08`** | [`dynamics.mjs`](./dynamics.mjs) (Eq. 4.2) | **PASS** — 器官別臨界減衰2次系（`velum 54 < body 78 < lip 88 < tip 124 rad/s`）、30 ms 短子音伏せ時 ±20 ms 痕跡復元 `>= 85%` |
| **`DM07`** | [`dynamics.mjs`](./dynamics.mjs) (Eq. 4.3) / [`canon_map.mjs`](./canon_map.mjs) | **PASS** — 4レジーム、調音点重心 `/s/ > /sh/ > /p/`、コア浮動小数密度 **`11.39 / 100行`**（`<= 12`） |
| **`DM06`** | [`vessel.mjs`](./vessel.mjs) / [`planner.mjs`](./planner.mjs) | **PASS** — ダンパー無し `applyVesselExact` 誤差 `< 1e-11`、Lie `log/exp < 1e-12`、声紋監査 100%、同一 12 B 譜面から **7話者（`demon` 含む）** 全員 `COHERENT` & `clk=false` |

## `yata` `dev/v0.14` 外部物理レンズ監査（True-`demon` 校正版）

### 短文: `「おはよう、きょうもいいてんきだね。」`

| 話者 | Core-6 | F0 | HNR | Silk | Intimacy | Alive | F65 / F74 | Link 01 (共有DM / 単独) | Air-Caress | Sobriety | LAG asym |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `DM06:neutral` | **0/6** | 224 Hz | 22.1 dB | 0.93 | 0.80 | 0.89 | N / N | **0.423 / 0.423 ✓** | **clk=false ✓** | **99%** | 0.67 |
| `DM06:akina_mc` | **0/6** | 263 Hz | 22.6 dB | 0.99 | 0.79 | 0.89 | N / N | **0.485 / 0.522 ✓** | **clk=false ✓** | **96%** | 0.58 |
| `DM06:hidamari` | **0/6** | 304 Hz | 22.3 dB | 0.99 | 0.80 | 0.92 | N / N | **0.435 / 0.435 ✓** | **clk=false ✓** | **100%** | 0.79 |
| `DM06:yorukaze` | **0/6** | 209 Hz | 23.1 dB | 0.92 | 0.82 | 0.92 | N / N | **0.350 / 0.445 ✓** | **clk=false ✓** | **100%** | 0.63 |
| `DM06:haku_baritone` | **0/6** | 135 Hz | 21.2 dB | 0.23 | 0.49 | 0.88 | N / N | **0.357 / 0.403 ✓** | **clk=false ✓** | **80%** | 0.41 |
| `DM06:suzume_bright` | **0/6** | 328 Hz | 20.3 dB | 0.98 | 0.75 | 0.94 | N / N | **0.516 ✓** / 0.335 | **clk=false ✓** | **97%** | 0.70 |
| **`DM06:demon`** | **0/6** | **288 Hz** | **22.7 dB** | **0.98** | **0.82** | **0.92** | **N / N** | **0.404 / 0.441 ✓** | **clk=false ✓** | **100%** | **0.85** |

### 長文（疑問文＋摩擦・破擦多め）: `「おはよう、きょうもいいてんきだね。ねえ、わたしのこえ、ちゃんととどいてる？」`

| 話者 | Core-6 | F0 | HNR | Silk | Intimacy | Alive | F65 / F74 | Air-Caress | Sobriety | LAG asym |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `DM06:neutral` | **0/6** | 224 Hz | 21.9 dB | 0.93 | 0.64 | 0.91 | N / N | **clk=false ✓** | **96%** | 0.69 |
| `DM06:akina_mc` | **0/6** | 261 Hz | 22.0 dB | 0.98 | 0.58 | 0.90 | N / N | **clk=false ✓** | **92%** | 0.67 |
| `DM06:hidamari` | **0/6** | 299 Hz | 21.5 dB | 1.00 | 0.64 | 0.93 | N / N | **clk=false ✓** | **98%** | 0.75 |
| `DM06:yorukaze` | **0/6** | 208 Hz | 22.5 dB | 0.90 | 0.65 | 0.92 | N / N | **clk=false ✓** | **99%** | 0.72 |
| `DM06:haku_baritone` | **0/6** | 135 Hz | 20.5 dB | 0.23 | 0.33 | 0.88 | N / N | clk=true | 49% | 0.42 |
| `DM06:suzume_bright` | **0/6** | 321 Hz | 19.7 dB | 0.98 | 0.58 | 0.94 | N / N | **clk=false ✓** | **95%** | 0.65 |
| **`DM06:demon`** | **0/6** | **286 Hz** | **22.3 dB** | **0.98** | **0.66** | **0.92** | **N / N** | **clk=false ✓** | **98%** | **0.86** |

### 対 本物 `demon-54.9s.wav` スペクトル一致（長文 `DM06:demon`）

- **F0 中央値**: 本物 `287.4 Hz` vs `DM06:demon` **`285.7 Hz`**（旧混入 `e481f84`: `352 Hz`）
- **倍音傾斜 `H1..H12` MAE**: 旧 `e481f84` `20.78 dB` → **`3.79 dB`**
- **20-ERB 包絡 MAE（120 Hz–11.5 kHz）**: 旧 `e481f84` `29.21 dB` → **`3.99 dB`**（`276–7,872 Hz` 15帯域の中央値誤差 `1.3 dB`）
- **5母音ブラインド分離（`DM06:demon`）**: `/a/` `[889, 1638]`, `/i/` `[381, 2600]`, `/u/` `[466, 1862]`, `/e/` `[568, 2502]`, `/o/` `[608, 1168]` Hz（全5母音 Core-6 `0/6`）

## 次段（`DM05` → `DM01`）への宿題

- 日本語アクセント辞書の自動連携（`きょう↓も`, `い↓い て↓んき` 等）および無声破裂音（`/k, t/`）の `MIMI` 局所境界最適化、さらに長文における `haku_baritone` の低域ジャーク低減は、次段 **`DM05`（`MIMI R21.2` ＋ `VesselOp⁻¹` による声紋ゼロ逆蒸留）** で実話者の調音軌跡から直接最適化する。
