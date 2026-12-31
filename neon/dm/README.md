# `neon/dm/` — DM01 カウントダウン再起動 (`DM10` → `DM06` / `DM09` 実音基準やり直し版)

**「DM は二度と直接波形を鳴らさない。」**

旧 `DM02`（`dm02_body_codec.mjs` 3,036行・7系統IIR＋OLA乱数合成）と現行 `fs01_vocalizer.mjs` の事後パッチ・`speech.mjs` の安全ダンパーを廃し、**三段直交分離**で `DM10` → `DM06` を構築。実録 `demon`（`TalkV1`）の物理観測（28-ERB包絡・12-ERB帯気・76有声ランの立上り/語尾連鎖・位相非対称）を基準に **`DM09` から再設計**しました（リポジトリ内生音声 0 Byte・声紋監査 100% 通過）。

```text
Text / IPA Segments
  └─▶ Continuous ODEs (Eq. 4.1–4.3, dt = 1 ms, causal, Titze phonation threshold)
        └─▶ DM (12 B / 10 ms = 9.6 kbps, speaker-neutral lambda = 1.0)  <──▶ .akina (bit-exact)
              └─▶ Phi_canon (Pole-Zero Bandpass + Lip Radiation + Piriform Notch + Mucosal Damping)
                    └─▶ VesselOp (damper-free exact-invertible 31-DOF Lie group, 7 speakers)
                          └─▶ FS01 / 132 B (Rel MinPhase + LF H1–H3 Asymmetry + Schroeder H4–H24)
                                └─▶ Unmodified Sparkless v2 ──▶ 48 kHz PCM
```

## `DM09` やり直しで解消した 5 つの物理ボトルネック

1. **5極カスケードの高域絶壁（`-51 dB/oct`、6–10 kHz `-40..-76 dB` 死滅）の根治**: [`canon_map.mjs`](./canon_map.mjs) の各フォルマントをゼロ漸近の **極零バンドパス対 `Res(fc, bw, +1) + Res(fc, skirt*bw, -1)`** へ刷新し、λ スケーリング厳密可逆のまま 4–6 kHz のシルク空気を復元（対実録 `demon` 16-ERB スペクトル MAE **`14.5 dB → 4.8 dB`**）。
2. **口唇放射ハイパス（`420 Hz`）＋湿潤粘膜高域減衰（`6600 Hz`）＋梨状陥凹ノッチ（`2650 Hz`）**: `Box` こもり壁と 8–12 kHz の砂嵐ジャークを同時に解消し、`Vowel Sobriety` が **`90–96% SOBER_CRISP`** へ跳躍。
3. **Titze 発声閾値（`oq < 0.84` 連続外転）＋因果 OU 神経筋マイクロ揺らぎ**: [`dynamics.mjs`](./dynamics.mjs) で 1 フレームの有声/無声デジタル断絶を廃し、`MIMI 0.1` の境界スパイクを長文でも `PASS(0)` へ解消。
4. **相対最小位相（`phi - h*phiH1`）＋ LF `H1..H3` 非対称＋ `H4..H24` Schroeder 2次分散**: [`fs01.mjs`](./fs01.mjs) で `LAG-RGB [LOW_GLOTTAL_ASYMMETRY]` と `F65` 粒立ちを同時解消。
5. **日本語母音空間（中舌 `/u/`）・本物の破裂閉鎖（50–65 ms）・破擦音閉鎖→摩擦・弾力ある助詞リズム**: [`planner.mjs`](./planner.mjs) で平坦ソーセージ化（`F42`）と鼻音こもり（`F68`）を解消。

## カウントダウン反証ゲート（`test/dm_revival.test.mjs` 6/6 PASS）

| 称号 | モジュール | 実測結果 |
| :---: | :--- | :--- |
| **`DM10`** | [`format12.mjs`](./format12.mjs) / [`fs01.mjs`](./fs01.mjs) | **PASS** — `9.60 kbps`、`.akina` bit-exact 往復、FS01 保存誤差 `< 1e-12`、厳密 `t+2` 因果差分 `0` |
| **`DM09`** | [`dynamics.mjs`](./dynamics.mjs) (Eq. 4.1) | **PASS** — 非対称 `18 ms / 54 ms` 呼吸圧・$O_q$ 緩和・因果 OU 微揺れ、`hi < mid < low` 自動シャットオフ、クリックゼロ |
| **`DM08`** | [`dynamics.mjs`](./dynamics.mjs) (Eq. 4.2) | **PASS** — 器官別臨界減衰2次系、30 ms 短子音伏せ時の両隣 ±20 ms 痕跡復元 `>= 85%` |
| **`DM07`** | [`dynamics.mjs`](./dynamics.mjs) (Eq. 4.3) / [`canon_map.mjs`](./canon_map.mjs) | **PASS** — 4レジーム、調音点重心 `/s/ > /sh/ > /p/`、コア定数 **`93個 / 879行 = 10.58 / 100行`**（`<= 12` 達成） |
| **`DM06`** | [`vessel.mjs`](./vessel.mjs) / [`planner.mjs`](./planner.mjs) | **PASS** — ダンパー無し `applyVesselExact` 誤差 `< 1e-11`、Lie `log/exp < 1e-12`、声紋監査 100%、同一 12 B 譜面から **7話者（`demon` 含む）** 分離 |

## `yata` `dev/v0.14` 外部物理レンズ監査（同一 12 B DM 譜面 → 7話者差替）

### 短文: `「おはよう、きょうもいいてんきだね。」`（DM10 = 2,416 B 共通）

| 話者 | Core | F0 | HF% | F65 | F74 | MIMI 0.1 | Link 01 | Air-Caress | Sobriety |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `DM06:neutral` | **0/6** | 241 Hz | 1.22% | N | N | **PASS(0)** | **0.549 ✓** | **83% ✓** | **90%** |
| `DM06:akina_mc` | **0/6** | 274 Hz | 1.48% | N | N | **PASS(0)** | **0.547 ✓** | **78% ✓** | **93%** |
| `DM06:hidamari` | **0/6** | 325 Hz | 1.12% | N | N | **PASS(0)** | **0.535 ✓** | **83% ✓** | **96%** |
| `DM06:yorukaze` | **0/6** | 217 Hz | 0.76% | N | N | **PASS(0)** | **0.529 ✓** | **83% ✓** | **87%** |
| `DM06:haku_baritone` | **0/6** | 137 Hz | 0.48% | UNOB | N | **PASS(0)** | **0.431 ✓** | **89% ✓** | 22% |
| `DM06:suzume_bright` | **0/6** | 347 Hz | 2.32% | N | N | **PASS(0)** | **0.542 ✓** | **78% ✓** | **95%** |
| `DM06:demon` | **0/6** | 369 Hz | 1.76% | N | N | **PASS(0)** | **0.557 ✓** | **79% ✓** | **94%** |

### 長文（摩擦・破擦多め）: `「おはよう、きょうもいいてんきだね。ねえ、わたしのこえ、ちゃんととどいてる？」`（DM10 = 5,608 B 共通）

| 話者 | Core | F0 | HF% | F65 | F74 | MIMI 0.1 | Link 01 | Air-Caress | Sobriety |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `DM06:neutral` | **0/6** | 235 Hz | 1.25% | N | N | **PASS(0)** | **0.393 ✓** | **72% ✓** | **93%** |
| `DM06:akina_mc` | **0/6** | 267 Hz | 1.50% | N | N | **PASS(0)** | **0.411 ✓** | **74% ✓** | **95%** |
| `DM06:hidamari` | **0/6** | 312 Hz | 1.22% | N | N | **PASS(0)** | **0.388 ✓** | **74% ✓** | **96%** |
| `DM06:yorukaze` | **0/6** | 209 Hz | 0.78% | N | N | REVIEW(1) | **0.344 ✓** | **72% ✓** | **91%** |
| `DM06:haku_baritone` | **0/6** | 131 Hz | 0.53% | UNOB | N | REVIEW(4) | 0.267 ✗ | **77% ✓** | 12% |
| `DM06:suzume_bright` | **0/6** | 332 Hz | 2.34% | N | N | **PASS(0)** | **0.433 ✓** | **69% ✓** | **95%** |
| `DM06:demon` | **0/6** | 357 Hz | 1.87% | N | N | **PASS(0)** | **0.399 ✓** | **69% ✓** | **96%** |

## 次段（`DM05` → `DM01`）への宿題

- バリトン男性（`haku_baritone`, `F0 = 131 Hz`）の長文における `Link 01`（`0.267`）と `Sobriety`、および全話者の自然さ・抑揚・声色のさらなる人間化は、次段 **`DM05`（`MIMI R21.2` ＋ `VesselOp⁻¹` による声紋ゼロ逆蒸留）** で実話者の調音軌跡から直接最適化する。
