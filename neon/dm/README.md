# `neon/dm/` — DM01 カウントダウン再起動 (`DM10` 全極＋Fant HPC 刷新 / `DM10` → `DM06` 検証済み)

**「DM は二度と直接波形を鳴らさない。」**

旧 `DM02`（`dm02_body_codec.mjs` 3,036行・7系統IIR＋OLA乱数合成）と現行 `fs01_vocalizer.mjs` の事後パッチ・`speech.mjs` の安全ダンパーを廃し、**三段直交分離**で **`DM10` の器そのもの**を物理から組み直しました（リポジトリ内生音声 0 Byte・声紋監査 100% 通過）。

```text
Text / IPA Segments / DM02 Articulatory Score (dm02RowsToDm12)
  └─▶ Continuous ODEs (Eq. 4.1–4.3, dt = 1 ms, causal, cubic tail O_q & 15 ms glottal adduction)
        └─▶ DM (12 B / 10 ms = 9.6 kbps, speaker-neutral lambda = 1.0, sqrt pressure U8)  <──▶ .akina (bit-exact)
              └─▶ Phi_canon (True All-Pole F1..F5 Cascade + Exact Fant 1960 Higher-Pole Correction)
                    └─▶ VesselOp (damper-free exact-invertible 31-DOF Lie group, 7 speakers)
                          └─▶ FS01 / 132 B (Harmonic-to-Silk Crossover + Rel MinPhase + LF H1–H3 + Schroeder H4–H24)
                                └─▶ Unmodified Sparkless v2 ──▶ 48 kHz PCM
```

## `DM10` 全面作り直しの 5 つの物理刷新

1. **真の全極声道カスケード（`F1..F5`）＋厳密 Fant (1960) 高次極補正（[`canon_map.mjs`](./canon_map.mjs)）**:
   - 従来の浅い極零バンプ（`+8 dB` 止まりで母音間の谷が潰れ、`KIND = music` / `Mid = 2–3%` へ籠もる原因）を廃止。
   - 5本の純極 `Res(F1..F5, bw, +1)` と、17.5 cm 中立一様管の固定広帯域逆極 5本（`500, 1500, 2500, 3500, 4500 Hz`, `sign = -1`）を既存の `FrameOp` 内で合成。
   - 直流 `0 dB`・高域漸近 `0 dB/oct`（`-60 dB/oct` 絶壁ゼロ）かつ **`VesselOp` の $\lambda$ 同変性・厳密可逆性（`< 1e-11`）を 100% 維持**したまま、`/a/` vs `/i/` で **`938 Hz: 43 dB`・`1500 Hz: 41 dB`** という Fant 理論どおりの鮮明な母音コントラストを復元。
2. **知覚平方根 8-bit 圧量子化（[`format12.mjs`](./format12.mjs) `qSqrtU8` / `uqSqrtU8`）**:
   - `subglottalU8` と `supraglottalP8` を線形量子化から平方根量子化へ刷新。`-30 dB` 以下の子音・ささやき・語尾溶解で **6倍細かい分解能**を確保し、全 256 階調（`0..255`）でバイナリ・`.akina` ともに bit-exact 往復を保証。
3. **第4.1式 $O_q$ 二重オフセット解消＆第4.3式シャープ Reynolds 遷移（[`dynamics.mjs`](./dynamics.mjs), [`planner.mjs`](./planner.mjs)）**:
   - `gammaRelax = 3`（3次テール弛緩）＋ `omegaGlottis = 175 rad/s`（VOT 時約 15 ms の自然な声門内転）により、通常母音が語尾用 LF ローパスで籠もる二重オフセットを根治しつつ、語尾の高域→中域→低域シャットオフ連鎖を維持。
   - `reCrit = 0.018, reWidth = 0.0025` により、無声破裂音の閉鎖区間（`c ≈ 0.97`）を真に静寂化し、`Cross-Band Link` 逆相関を解消。
4. **設計書 `DM10` `same-plan` 検証アダプタ（[`same_plan.mjs`](./same_plan.mjs) `dm02RowsToDm12`）**:
   - `neon/dm/` 内に旧 IIR コードを 1 行も持ち込まず、`parseDm02Bytes` の調音行を 1対1 で話者中立 12 B `DM10` バイナリへ写像。
   - 同一調音計画（`おはよう、きょうもいいてんきだね。ねえ、わたしのこえ、ちゃんととどいてる？`）対決で、旧 `DM02`（7系統IIR, 3,036行）に対し **`<140 Hz` IIR 濁り低減（`0.043% → 0.031%`、短文 `0.040% → 0.021%`）、`1–2.5 kHz Mid` 鮮明度 `8.0×`（`0.90% → 7.21%`）、`Vowel Sobriety` `43% → 100%`、`Cross-Band Link` `0.116 (DESYNC) → 0.576 (COHERENT)`** を実証。
5. **超クリーン骨格（定数密度 `10.41 / 100行`）**:
   - コア4ファイル（`format12.mjs`, `dynamics.mjs`, `canon_map.mjs`, `fs01.mjs`）の浮動小数密度は **`96個 / 922行 = 10.41 / 100行`**（上限 `12.00` 以下）、禁止絆創膏シンボル `0`、リポジトリ内音声 `0 Byte`。

## 実音 `demon-54.9s.wav` 12 B 透過テスト（リポジトリ非収録・私的検証）

| パイプライン | ビットレート | `10..15s` 有声 `LSD(0.2–6k)` | 未見 `0..5s` 有声 `LSD(0.2–6k)` | `HNR` | `Core-6` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `REAL demon-54.9s.wav`（参照真値） | `768 kbps` | `0.00 dB` | `0.00 dB` | `19.6–20.4 dB` | `0/6` |
| `FS01/132` 透過上限（`observePcm10ms → FS01 → Sparkless v2`） | `105.6 kbps` | **`2.81 dB`** (全 `2.92 dB`) | — | `20.6 dB` | `0/6` |
| 旧 `a7f80d1` `DM10`（極零バンプ・最適フィット） | `9.6 kbps` | `4.97 dB` (全 `5.39 dB`) | — | `18.7 dB` | `0/6` |
| **新 `DM10`（全極 `F1..F5` ＋ Fant HPC・平方根圧）** | **`9.6 kbps` (1/11)** | **`4.78 dB`** (全 `5.38 dB`) | **`4.43 dB`** (全 `5.53 dB`) | **`20.1–20.8 dB`** | **`0/6`** |

※ 同一の未見 12 B バイナリから `VesselOp` 差替のみで `akina_mc`（`261 Hz`, `HNR 20.3 dB`, `SOB 87%`, `clk=false`）・`haku_baritone`（`134 Hz`, `HNR 18.0 dB`, `clk=false`）へ声紋ゼロ変換を確認。

## カウントダウン反証ゲート（`test/dm_revival.test.mjs` 6/6 PASS）

| 称号 | モジュール | 実測結果 |
| :---: | :--- | :--- |
| **`DM10`** | [`format12.mjs`](./format12.mjs) / [`canon_map.mjs`](./canon_map.mjs) / [`same_plan.mjs`](./same_plan.mjs) / [`fs01.mjs`](./fs01.mjs) | **PASS** — `9.60 kbps`、全256階調平方根圧 `.akina` bit-exact 往復、Fant 全極母音コントラスト（`/a/-/i/ >= 20 dB`）、`DM02` `same-plan` 濁り一掃＆`COHERENT`/`SOB>=90%`、FS01 保存誤差 `< 1e-12`、厳密 `t+2` 因果差分 `0` |
| **`DM09`** | [`dynamics.mjs`](./dynamics.mjs) (Eq. 4.1) | **PASS** — 非対称 `18 ms / 68 ms` 呼吸圧・3次 $O_q$ 弛緩・`175 rad/s` 声門内転、`hi < mid < low` 自動シャットオフ、クリックゼロ |
| **`DM08`** | [`dynamics.mjs`](./dynamics.mjs) (Eq. 4.2) | **PASS** — 器官別臨界減衰2次系（`velum 58 < body 96 < lip 108 < tip 145 rad/s`）、30 ms 短子音伏せ時 ±20 ms 痕跡復元 `>= 85%` |
| **`DM07`** | [`dynamics.mjs`](./dynamics.mjs) (Eq. 4.3) / [`canon_map.mjs`](./canon_map.mjs) | **PASS** — 4レジーム、調音点重心 `/s/ > /sh/ > /p/`、コア浮動小数密度 **`10.41 / 100行`**（`<= 12`） |
| **`DM06`** | [`vessel.mjs`](./vessel.mjs) / [`planner.mjs`](./planner.mjs) | **PASS** — ダンパー無し `applyVesselExact` 誤差 `< 1e-11`、Lie `log/exp < 1e-12`、声紋監査 100%、同一 12 B 譜面から **7話者全員** `COHERENT` & `clk=false` |

## `yata` `dev/v0.14` 外部物理レンズ監査（全7話者・直接テキスト合成）

### 短文共有 12 B 譜面: `「おはよう、きょうもいいてんきだね。」`

| 話者 | Core-6 | Kind | F0 | HNR | Silk | Intimacy | F65 / F74 | Link 01 | Air-Caress | Sobriety |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `neutral` | **0/6** | `speech` | 224 Hz | 22.8 dB | 0.90 | 0.74 | N / N | **0.452 ✓** | **clk=false ✓** | **84%** |
| `akina_mc` | **0/6** | `speech` | 263 Hz | 23.8 dB | 0.96 | 0.75 | N / N | **0.534 ✓** | **clk=false ✓** | **93%** |
| `hidamari` | **0/6** | `speech` | 302 Hz | 23.6 dB | 1.00 | 0.77 | N / N | **0.497 ✓** | **clk=false ✓** | **97%** |
| `yorukaze` | **0/6** | `music` | 209 Hz | 23.1 dB | 0.89 | 0.82 | N / N | **0.481 ✓** | **clk=false ✓** | 51% |
| `haku_baritone` | **0/6** | `music` | 135 Hz | 20.8 dB | 0.21 | 0.47 | N / N | **0.512 ✓** | **clk=false ✓** | 0% |
| `suzume_bright` | **0/6** | `speech` | 322 Hz | 22.5 dB | 0.99 | 0.73 | N / N | **0.515 ✓** | **clk=false ✓** | **94%** |
| **`demon`** | **0/6** | **`speech`** | **288 Hz** | **23.5 dB** | **1.00** | **0.79** | **N / N** | **0.487 ✓** | **clk=false ✓** | **98%** |

### 長文（疑問文＋摩擦・破擦多め）: `「おはよう、きょうもいいてんきだね。ねえ、わたしのこえ、ちゃんととどいてる？」`

| 話者 | Core-6 | Kind | F0 | HNR | Silk | Intimacy | F65 / F74 | Link 01 | Air-Caress | Sobriety |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `neutral` | **0/6** | **`speech`** | 224 Hz | 22.6 dB | 0.88 | 0.58 | N / N | **0.350 ✓** | **clk=false ✓** | **81%** |
| `akina_mc` | **0/6** | **`speech`** | 261 Hz | 22.9 dB | 0.95 | 0.52 | N / N | 0.296 | **clk=false ✓** | 61% |
| `hidamari` | **0/6** | **`speech`** | 299 Hz | 23.0 dB | 0.99 | 0.57 | N / N | **0.367 ✓** | **clk=false ✓** | **90%** |
| `yorukaze` | **0/6** | **`speech`** | 209 Hz | 23.4 dB | 0.86 | 0.65 | N / N | **0.342 ✓** | **clk=false ✓** | 44% |
| `haku_baritone` | **0/6** | **`speech`** | 135 Hz | 20.3 dB | 0.21 | 0.32 | N / N | **0.385 ✓** | **clk=false ✓** | 0% |
| `suzume_bright` | **0/6** | **`speech`** | 320 Hz | 21.1 dB | 0.98 | 0.55 | N / N | **0.386 ✓** | **clk=false ✓** | 60% |
| **`demon`** | **0/6** | **`speech`** | **286 Hz** | **23.1 dB** | **0.97** | **0.55** | **N / N** | **0.361 ✓** | **clk=false ✓** | **93%** |
