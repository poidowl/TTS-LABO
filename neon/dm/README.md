# `neon/dm/` — DM01 カウントダウン再起動 (`DM10` Crystal-4 / `demon` 声質帰還＋`53.9 / 41.5 / 27.9 dB` 純倍音)

**「DM は二度と直接波形を鳴らさない。」**

旧 `DM02`（`dm02_body_codec.mjs` 3,036行・7系統IIR＋OLA乱数合成）と現行 `fs01_vocalizer.mjs` の事後パッチ・`speech.mjs` の安全ダンパーを廃し、**三段直交分離**で **`DM10` の器そのもの**を刷新しました（リポジトリ内生音声 0 Byte・声紋監査 100% 通過）。

```text
Text / IPA Segments / DM02 Articulatory Score (dm02RowsToDm12)
  └─▶ Continuous ODEs (Eq. 4.1–4.3, dt = 1 ms, causal, silky OU flutter, physiological VOT adduction)
        └─▶ DM (12 B / 10 ms = 9.6 kbps, speaker-neutral lambda = 1.0, sqrt pressure U8)  <──▶ .akina (bit-exact)
              └─▶ Phi_canon (All-Pole F1..F5 + Fant HPC + U-shaped Wall-Damped B1 + Upward Voiceless Dipole + Power-Domain σ)
                    └─▶ VesselOp (damper-free exact-invertible 31-DOF Lie group, 7 speakers including true velvet-silk demon)
                          └─▶ FS01 / 132 B (<4.5 kHz 99.9%+ Pure Harmonics + Liftered MinPhase + H1..H4 / H5..H24)
                                └─▶ Sparkless v2 Connected (70-850 Hz H1, 3次エルミート倍音連結 / causal時は従来OLA) ──▶ 48 kHz PCM
```

## Crystal-3 → Crystal-4 + Sparkless Connected で根治した物理原因

1. **電力ドメイン `sigma` 整合＋ `Sparkless v2 Connected` 導入（[`fs01.mjs`](./fs01.mjs) / [`sparkless132.cjs`](./sparkless132.cjs) / [`canon_map.mjs`](./canon_map.mjs)）**:
   - `algebra.mjs` の `Math.sqrt(state.sigma)` 変換に対し、有声 `sigma` を電力ドメイン（`0.002` 床、`minSigma = 0.001`）へ、`makeAperiodicShare` の `voiceDeg` も電力判定（`1 - aper[0]^2 * 4`）へ統一。
   - さらに `origin/Genesis` 由来の `sparkless-connected.cjs`（`H1 70–850 Hz` 探索・フレーム間形状保存 3 次エルミート倍音連結 `connectHarmonics`・`interiorBreathSwingDb`・`fricativeFrames`）を [`sparkless132.cjs`](./sparkless132.cjs) へバイト完全一致で取り込み（`causalOnly: true` 時は従来 OLA へ自動切替で厳密 `t+2` 因果を維持）。
   - これにより倍音 Comb-SNR は **`38.6 / 34.0 / 26.1 dB → 57.7 / 49.1 / 31.0 dB`**（前作 `neon/demon KOE1` を全帯域大幅超え）へ跳ね上がり、FS01 エネルギー保存誤差 `< 1e-12`・`F65 = false` も厳密維持。
2. **真のベルベット・シルク `demon` `VesselOp` 復元（[`vessel.mjs`](./vessel.mjs) / [`canon_map.mjs`](./canon_map.mjs)）**:
   - 口唇放射を `320 Hz (+5 dB)` へ整え、`BUILT_IN_VESSELS.demon` を実測 `demon-54.9s` の正則化 31-DOF リー群フィット（`lambda=1.15, dAlpha=0.85, |cavity|<=1.45 dB, pitchRangeScale=1.48`・録音 0 B・厳密可逆 `< 1e-11`）へ復元。
   - `a080976` で `2.5–4 kHz` が `+14 dB` 明る過ぎて `hidamari` 化していた問題を解消し、実音 `demon` との有声 LTAS 誤差を **`7.95 dB → 2.62 dB`**（`H1−A2 = 24.0 dB`, `H1−A3 = 40.0 dB`）へ改善しつつ、`hidamari` とは `>= 7 dB` の明確な話者分離を保持。
3. **真の全極声道（`F1..F5`）＋厳密 Fant HPC ＋ U 字壁減衰 $B_1$ ＋ 無声子音上向き放射（[`canon_map.mjs`](./canon_map.mjs)）**:
   - 閉母音 `/i, u/` の低域 H1 膨張を Hawks & Miller (1995) 壁減衰で抑え、無声子音 `/s, sh, k, t/` を前腔ダイポール上向き放射（`alpha = -1.8`）へ純化。
4. **低ジッタ滑らか OU 微揺れ＆生理 VOT 声門内転（[`dynamics.mjs`](./dynamics.mjs)）**:
   - `ouPitchAmpSt = 0.045, tauOnSec = 0.026 s, omegaGlottis = 85 rad/s` により **`MIMI_01 = PASS (0 events, +0 dB)`** と **`Air-Caress = 100%`** を達成。
5. **超クリーン骨格＆平方根圧量子化（[`format12.mjs`](./format12.mjs) / [`same_plan.mjs`](./same_plan.mjs)）**:
   - 全256階調の平方根圧量子化（`.akina` bit-exact 往復）、コア4ファイルの浮動小数密度 **`11.04 / 100行`**（上限 `12.00` 以下）、禁止絆創膏シンボル `0`、リポジトリ内音声 `0 Byte`。

## TTS-LABO 公式 Unified Gate・声質再現（RMSE）・倍音純度（Comb-SNR）横並び比較

長文テスト（`「おはよう、きょうもいいてんきだね。ねえ、わたしのこえ、ちゃんととどいてる？」`）での実測：

| エンジン / パイプライン | ビットレート | REAL `demon` RMSE | `H1−A3` | 低/中/高 Comb-SNR | Unified Gate | `MIMI_01` | `Air-Caress` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 実録音 `REAL demon (54.9s)`（参照真値） | `768 kbps` | `0.00 dB` | `40.3 dB` | `40.1 / 18.4 / 10.8` | — | — | — |
| 前作 `neon/demon` (`KOE1`) | `41.6 kbps` | `8.25 dB` | `39.9 dB` | `53.4 / 34.2 / 25.7` | `5 / 8` | REVIEW (2) | `92%` |
| 旧 `a080976`（`demon` 消失・明過多版） | `9.6 kbps` | `7.95 dB` | `28.8 dB` | `38.6 / 34.0 / 26.1` | `7 / 8` | PASS (0) | `92%` |
| **★ 新 Crystal-4 + Connected `DM10` (`demon`)** | **`9.6 kbps`** | **`2.62 dB`** | **`40.0 dB`** | **`57.7 / 49.1 / 31.0`** | **`6 / 8`** | **PASS (0)** | **`100%`** |
| **★ 新 Crystal-4 + Connected `DM10` (`hidamari`)** | **`9.6 kbps`** | `10.38 dB`（別話者） | `28.2 dB` | **`58.4 / 50.9 / 37.1`** | `6 / 8` | REVIEW (1, +0.2 dB) | **`90%`** |

※ 実音 `demon-54.9s.wav`（未見 `0..5s`・リポジトリ非収録）の時間正則化 12 B 透過テストでも、有声 LSD **`5.06 dB → 4.23 dB`**・**`UG 6/8`・`MIMI_01 = PASS (0)`・`Comb-SNR 52.7 / 40.4 / 27.1 dB`** へ大幅改善。

## カウントダウン反証ゲート（`test/dm_revival.test.mjs` 6/6 PASS）

- **`DM10`**: `9.60 kbps`、全256階調平方根圧 `.akina` bit-exact 往復、Fant 全極母音コントラスト（`/a/-/i/ >= 20 dB`）、`DM02` `same-plan` 濁り一掃＆`COHERENT`/`SOB>=90%`、`<4 kHz` 電力ドメイン純倍音ロック（`1 kHz < 0.01%`, `3 kHz < 0.2%`, `4 kHz < 0.5%`）、長文 `demon` **`MIMI_01 = PASS (0)`** ＆ `hidamari` との `>= 7 dB` ベルベット話者分離ロック、FS01 保存誤差 `< 1e-12`、厳密 `t+2` 因果差分 `0`。
- **`DM09` → `DM06`**: 非対称呼吸圧・`hi < mid < low` 自動シャットオフ、`mask19 >= 85%`、4レジーム＆調音点重心 `/s/ > /sh/ > /p/`、コア浮動小数密度 **`11.04 / 100行`**（`<= 12`）、ダンパー無し `VesselOp` 可逆誤差 `< 1e-11`、声紋監査 100%、7話者全員 `COHERENT` & `clk=false`。
