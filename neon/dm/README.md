# `neon/dm/` — DM01 カウントダウン再起動 (`DM10` → `DM06` 達成)

**「DM は二度と直接波形を鳴らさない。」**

旧 `DM02`（`dm02_body_codec.mjs` 3,036行・7系統IIR＋OLA乱数合成）と現行 `fs01_vocalizer.mjs` の事後パッチ（`ATTACK_DB` / `RELEASE_DB` / `PAUSE_FLOOR` / `shapedEQ` / `rawEQ`）および `speech.mjs` の安全ダンパー（`0.45 / 0.65 / 0.55 / 0.35`）を丸ごと廃し、**三段直交分離**で `DM10` からカウントダウン昇格を再開した新コアです。

```text
Text / IPA Segments
  └─▶ Continuous ODEs (Eq. 4.1–4.3, dt = 1 ms, causal)
        └─▶ DM (12 B / 10 ms = 9.6 kbps, speaker-neutral lambda = 1.0)  <──▶ .akina (bit-exact)
              └─▶ Phi_canon (analytic VocalState on VACUUM)
                    └─▶ VesselOp (damper-free exact-invertible 31-DOF Lie group)
                          └─▶ FS01 / 132 B (Schroeder quadratic phase dispersion)
                                └─▶ Unmodified Sparkless v2 ──▶ 48 kHz PCM
```

## モジュール構成

| ファイル | 責務 | 役割 / 特徴 |
| :--- | :--- | :--- |
| [`format12.mjs`](./format12.mjs) | **`DM10` 12 B / 10 ms 話者中立仕様** | `int16` 相対半音 `dPitchStQ16`、ERB 量子化 `F1/F2/F3`（`f3Rhotic` 下限 1450 Hz）、`lipRound`、`glottalOq`、`supraglottalP` と `.akina` 可逆変換 |
| [`dynamics.mjs`](./dynamics.mjs) | **`DM09`/`DM08`/`DM07` 連続3方程式** | Eq. 4.1 非対称呼吸圧・$O_q$・ピッチ結合、Eq. 4.2 器官別臨界減衰2次系、Eq. 4.3 口腔蓄圧・ノズル剪断乱流（`dt = 1 ms` 厳密因果積分） |
| [`canon_map.mjs`](./canon_map.mjs) | **標準声道写像 $\Phi_{\text{canon}}$** | 12 B 行から `FrameOp(VACUUM)` へ写像（Fant 高次極補正、口腔開口ゲート帯気、Stevens 前腔高域放射） |
| [`vessel.mjs`](./vessel.mjs) | **`DM06` 31自由度リー群 `VesselOp`** | ダンパー無し厳密可逆変換（誤差 `< 1e-11`）、閉形式 `vesselLog` / `vesselExp`、プライバシー監査、6種内蔵話者＋測地線ブレンド |
| [`algebra.mjs`](./algebra.mjs) | **Genesis `FrameOp` 半直積代数** | `poidowl/genesis@16d86f7` 由来・無改変 |
| [`fs01.mjs`](./fs01.mjs) | **FS01/132 射影 & エネルギー保存監査** | `P_harm + P_noise === 10^(0.1 * LEVEL)`（誤差 `< 1e-12`）、H5 超の Schroeder 2次位相分散 |
| [`sparkless132.cjs`](./sparkless132.cjs) | **Sparkless v2 波形復元器** | `poidowl/genesis@16d86f7` 由来・無改変（449行） |
| [`planner.mjs`](./planner.mjs) | **ゼロEQ記号プランナー** | `kanaToMoras`（`DM02_READING_REQUIRED` 継承）、日英独共通 IPA ターゲット表、20 ms V→C 調音先行 |
| [`index.mjs`](./index.mjs) | **統合エントリポイント** | `DM_RANK = "DM06"`, `synthesizeDm`, `synthesizeDmSegments`, `renderDmBytes` |

## カウントダウン反証ゲート達成状況（`test/dm_revival.test.mjs` 6/6 PASS）

| 称号 | 検証内容 | 実測結果 |
| :---: | :--- | :--- |
| **`DM10`** | 12 B/10 ms (`9.60 kbps`)、`.akina` bit-exact 往復、FS01 エネルギー保存、厳密 `t+2` 因果性 | **PASS**（保存誤差 `< 1e-12`、因果差分 `0`） |
| **`DM09`** | Eq. 4.1 非対称呼吸圧・$O_q$ 緩和、階段減衰無しの高域→中域→低域シャットオフ連鎖 | **PASS**（`hi < mid < low` 自動成立、クリックゼロ） |
| **`DM08`** | Eq. 4.2 器官別2次ダイナミクス、30 ms 短子音伏せ時の両隣 ±20 ms 痕跡復元（`>= 85%`） | **PASS** |
| **`DM07`** | Eq. 4.3 閉鎖/破裂/摩擦/母音の4レジーム、調音点スペクトル重心、コア定数密度 `<= 12 / 100行` | **PASS**（`/s/ 6380 Hz > /sh/ 4322 Hz > /p/ 1872 Hz`、**`9.16 floats / 100 lines`**） |
| **`DM06`** | ダンパー無し `VesselOp` 厳密可逆性、Lie `log/exp`、声紋監査、同一12 B譜面から6話者分離 | **PASS**（逆変換誤差 `< 1e-11`、`log/exp < 1e-12`、短文 6/6 `LINK COHERENT` & `MIMI PASS(0)`） |

## `yata` `dev/v0.14` 外部物理レンズ監査（同一 12 B DM 譜面 → 6話者差替）

### 短文: `「おはよう、きょうもいいてんきだね。」`（DM10 = 2,476 B 共通）

| 話者 / 方式 | Verdict (`core_veto`) | F0 | HF% | F65 | F74 | MIMI 0.1 | Link 01 | Air-Caress | Sobriety | SAN |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `legacy_dm02` (1,544 B) | `SURVIVED_KAWAII_CANDIDATE` | 273 Hz | 0.16% | UNOB | **Y** | PASS(0) | **-0.033 ✗** | 83% | 46% | 0.00 |
| `DM06:neutral` | `SURVIVED_KAWAII_CANDIDATE` | 234 Hz | 1.18% | N | N | **PASS(0)** | **0.402 ✓** | **97%** | 20% | 0.00 |
| `DM06:akina_mc` | `SURVIVED_KAWAII_CANDIDATE` | 270 Hz | 1.42% | N | N | **PASS(0)** | **0.464 ✓** | **92%** | 39% | 0.00 |
| `DM06:hidamari` | `SURVIVED_KAWAII_CANDIDATE` | 313 Hz | 1.10% | N | N | **PASS(0)** | **0.457 ✓** | **92%** | **85%** | 0.00 |
| `DM06:yorukaze` | `SURVIVED_KAWAII_CANDIDATE` | 212 Hz | 0.74% | N | N | **PASS(0)** | **0.416 ✓** | **89%** | 7% | 0.00 |
| `DM06:haku_baritone` | `SURVIVED_KAWAII_CANDIDATE` | 134 Hz | 0.48% | UNOB | N | **PASS(0)** | **0.435 ✓** | **89%** | 0% | 0.00 |
| `DM06:suzume_bright` | `SURVIVED_KAWAII_CANDIDATE` | 333 Hz | 1.86% | N | N | **PASS(0)** | **0.498 ✓** | **96%** | 58% | 0.00 |

### 長文（摩擦・破擦多め）: `「おはよう、きょうもいいてんきだね。ねえ、わたしのこえ、ちゃんととどいてる？」`（DM10 = 5,608 B 共通）

| 話者 / 方式 | Verdict (`core_veto`) | F0 | F65 | F74 | MIMI 0.1 | Link 01 | Air-Caress | Sobriety | SAN |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `legacy_dm02` (3,744 B) | **`REJECTED_UNKAWAII`** | 271 Hz | UNOB | **Y** | REVIEW(2) | 0.116 ✗ | 80% | 43% | 0.00 |
| `DM06:neutral` | `SURVIVED_KAWAII_CANDIDATE` | 226 Hz | N | N | REVIEW(1) | 0.216 ✗ | **95%** | 21% | 0.00 |
| `DM06:akina_mc` | `SURVIVED_KAWAII_CANDIDATE` | 257 Hz | N | N | **PASS(0)** | 0.285 ✗ | **96%** | 40% | 0.00 |
| `DM06:hidamari` | `SURVIVED_KAWAII_CANDIDATE` | 298 Hz | N | N | REVIEW(1) | 0.266 ✗ | **96%** | 59% | 0.00 |
| `DM06:yorukaze` | `SURVIVED_KAWAII_CANDIDATE` | 202 Hz | N | N | REVIEW(2) | 0.226 ✗ | **90%** | 3% | 0.00 |
| `DM06:haku_baritone` | `SURVIVED_KAWAII_CANDIDATE` | 127 Hz | UNOB | N | REVIEW(2) | 0.189 ✗ | **94%** | 0% | 0.00 |
| `DM06:suzume_bright` | `SURVIVED_KAWAII_CANDIDATE` | 317 Hz | N | N | **PASS(0)** | 0.317 ✗ | **93%** | **84%** | 0.00 |

## 正直な残課題（次段 `DM05` → `DM01` に向けて）

- **長文の摩擦/破擦区間（`/sh, ch, t/`）における `Link 01`（`0.19–0.32`）と低域話者での `Vowel Sobriety`**: 手書き定数でのパッチは禁止とし、次段 **`DM05`（`MIMI R21.2 --align-file` ＋ `VesselOp⁻¹` による声紋ゼロ逆蒸留）** で実話者の調音運動則から直接データ駆動で最適化する。
- **`DM04` 多言語単一カーネル**: すでに `f3Rhotic`（英語 `/er/`）と `lipRound`（独語 `/ue, oe/`）を同一カーネルで駆動可能。次は G2P と子音クラスタ重畳の本格接続。
- **`DM03` → `DM01`**: 対話呼吸・関西低起式・`kawaii` 三軸（うつくし・らうたし・をかし）の直交制御と最終耳監査。
