# `neon/dm/` — DM01 カウントダウン再起動 (`DM10` Crystal-3 刷新 / `Unified Gate 7/8`・`MIMI_01 = PASS (0)`)

**「DM は二度と直接波形を鳴らさない。」**

旧 `DM02`（`dm02_body_codec.mjs` 3,036行・7系統IIR＋OLA乱数合成）と現行 `fs01_vocalizer.mjs` の事後パッチ・`speech.mjs` の安全ダンパーを廃し、**三段直交分離**で **`DM10` の器そのもの**を Crystal-3 物理で刷新しました（リポジトリ内生音声 0 Byte・声紋監査 100% 通過）。

```text
Text / IPA Segments / DM02 Articulatory Score (dm02RowsToDm12)
  └─▶ Continuous ODEs (Eq. 4.1–4.3, dt = 1 ms, causal, silky OU flutter, physiological VOT adduction)
        └─▶ DM (12 B / 10 ms = 9.6 kbps, speaker-neutral lambda = 1.0, sqrt pressure U8)  <──▶ .akina (bit-exact)
              └─▶ Phi_canon (All-Pole F1..F5 + Fant HPC + U-shaped Wall-Damped B1 + Upward Voiceless Dipole)
                    └─▶ VesselOp (damper-free exact-invertible 31-DOF Lie group, 7 speakers)
                          └─▶ FS01 / 132 B (<4.5 kHz 99.6%+ Pure Harmonics + Liftered MinPhase + H1..H4 / H5..H24)
                                └─▶ Unmodified Sparkless v2 ──▶ 48 kHz PCM
```

## Crystal-3 クリア化刷新（`36117fe` → Crystal-3）で直した 5 つの物理原因

1. **`FS01/132` 4.5 kHz 以下の倍音純度復元（[`fs01.mjs`](./fs01.mjs)）**:
   - 旧版で `1.5–4.4 kHz`（`F2/F3` 明瞭帯）へ 250–800 倍の確率ノイズが混入していたクロスオーバーを Genesis 同等の `< 4.5 kHz` 99.6%+ 純倍音曲線（`4.5–7.4 kHz` へ絹の息ハローを分離）へ刷新。`partitionFramePower` と同一関数共有のため FS01 エネルギー保存誤差 `< 1e-12` を厳密維持。
   - ケプストラムリフタ（`n <= 20`）＋因果 1 次位相平滑＋ `H1..H4` 可干渉 / `H5..H24` 黄金角 Schroeder 分散により、位相ジッタと `F65` 粒立ちを同時解消。
2. **真の全極声道（`F1..F5`）＋厳密 Fant (1960) 高次極補正＋ U 字型壁減衰 $B_1(F_1)$（[`canon_map.mjs`](./canon_map.mjs)）**:
   - 閉母音 `/i, u/` の低域 H1 膨張を Hawks & Miller (1995) の U 字型声道壁減衰（`wallDamp = 95 * exp(-((f1-240)/115)^2)`）で抑え、口唇放射（`420 Hz, +6 dB`）＋現実的声門傾斜（`alphaModal = 1.9`）＋ `4.3 kHz` シルクロールオフ（`-22 dB`）で `0.5–4.3 kHz` の透明な抜けと `6–10 kHz` の滑らかさを両立。
3. **無声子音の真の前腔ダイポール上向き放射＆鼻音バランス（[`canon_map.mjs`](./canon_map.mjs)）**:
   - `/s, sh, k, t/` に有声の `-31 dB/dec` 傾斜と `F1` 低域極が掛かり 280 Hz がドス鳴りしていたバグを根治。無声閉鎖・摩擦は上向き放射（`alpha = -1.8`）へ純化し、鼻音 `/N, n, m/` の 280 Hz 過膨張も抑止。
4. **低ジッタ滑らか OU 微揺れ＆生理 VOT 声門内転（[`dynamics.mjs`](./dynamics.mjs)）**:
   - `ouPitchAmpSt = 0.045, tau = 0.09 s` で高次倍音の FM スミアを抑え、`tauOnSec = 0.026 s, omegaGlottis = 85 rad/s` により無声破裂音直後（`/k -> y/`）の `+10.8 dB` 衝撃スパイクを消滅させ **`MIMI_01 = PASS (0 events, +0 dB)`** を達成。
5. **超クリーン骨格＆平方根圧量子化（[`format12.mjs`](./format12.mjs) / [`same_plan.mjs`](./same_plan.mjs)）**:
   - 全256階調の平方根圧量子化（`.akina` bit-exact 往復）、コア4ファイルの浮動小数密度 **`11.15 / 100行`**（上限 `12.00` 以下）、禁止絆創膏シンボル `0`、リポジトリ内音声 `0 Byte`。

## TTS-LABO 公式 Unified Gate ＆ 帯域別クリア度（Comb-SNR）横並び比較

長文テスト（`「おはよう、きょうもいいてんきだね。ねえ、わたしのこえ、ちゃんととどいてる？」`）での実測：

| エンジン / パイプライン | ビットレート | Unified Gate | `MIMI_01` | `3.0–5.5 kHz` 倍音 SNR | `SOB` | `Link 01` | `Core-6` / `F65` / `F74` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 前作 `Genesis quickstart`（57,132定数） | `105.6 kbps` | `5 / 8` | **PASS (0)** | `28.2 dB` | `100%` | `0.654` | `0` / `Y` / `N` |
| 前作 `neon/demon` (`KOE1`) | `41.6 kbps` | `5 / 8` | REVIEW (2, +1 dB) | `21.1 dB` | `100%` | `0.419` | `0` / `N` / `N` |
| 旧 `36117fe` `DM10+ODE`（籠もり版） | `9.6 kbps` | `4 / 8` | REVIEW (3, +10.8 dB) | `13.3 dB` | `93%` | `0.350` | `0` / `N` / `N` |
| **★ 新 Crystal-3 `DM10+ODE` (`demon`)** | **`9.6 kbps`** | **`7 / 8`** | **PASS (0, +0 dB)** | **`19.9 dB`** | **`87%`** | **`0.492`** | **`0` / `N` / `N`** |
| **★ 新 Crystal-3 `DM10+ODE` (`hidamari`)** | **`9.6 kbps`** | **`7 / 8`** | **PASS (0, +0 dB)** | **`22.1 dB`** | **`88%`** | **`0.561`** | **`0` / `N` / `N`** |
| **★ 新 Crystal-3 `DM10+ODE` (`akina_mc`)** | **`9.6 kbps`** | `5 / 8` | REVIEW (2, +2.6 dB) | **`23.6 dB`** | `61%` | **`0.536`** | **`0` / `N` / `N`** |
| 旧 `DM02` 7系統IIR（3,036行） | `6.4 kbps` | `2 / 8` | REVIEW (2, +1.4 dB) | `4.9 dB` | `43%` | `0.116` | `0` / `N` / `Y` |
| **★ 新 Crystal-3 `DM10` (`same-plan`)** | **`9.6 kbps`** | **`4 / 8`** | REVIEW (2) | **`11.6 dB`** | **`99%`** | **`0.680`** | **`0` / `N` / `N`** |

※ 実音 `demon-54.9s.wav`（未見 `0..5s`・リポジトリ非収録）の時間正則化 12 B 透過テストでも **`UG 5/8`・`MIMI_01 = PASS (0)`・`SOB 92%`・`3–5.5 kHz SNR 16.7 dB`（同一 12 B → `akina_mc` も `UG 5/8`, `MIMI 0`, `SNR 18.9 dB`）** を達成。

## カウントダウン反証ゲート（`test/dm_revival.test.mjs` 6/6 PASS）

- **`DM10`**: `9.60 kbps`、全256階調平方根圧 `.akina` bit-exact 往復、Fant 全極母音コントラスト（`/a/-/i/ >= 20 dB`）、`DM02` `same-plan` 濁り一掃＆`COHERENT`/`SOB>=90%`、`<4 kHz` 純倍音ロック（`<= 0.5%` 雑音）、長文 `demon` **`MIMI_01 = PASS (0 events)`**、FS01 保存誤差 `< 1e-12`、厳密 `t+2` 因果差分 `0`。
- **`DM09` → `DM06`**: 非対称呼吸圧・`hi < mid < low` 自動シャットオフ、`mask19 >= 85%`、4レジーム＆調音点重心 `/s/ > /sh/ > /p/`、コア浮動小数密度 **`11.15 / 100行`**（`<= 12`）、ダンパー無し `VesselOp` 可逆誤差 `< 1e-11`、声紋監査 100%、7話者全員 `COHERENT` & `clk=false`。
