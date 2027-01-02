# グラスボックスDSPの深層数学・周辺物理・形式証明コデックス（2026年12月決定版）

`TTS-LABO`（`Carbon` / `Astra`）が踏み込んでいる「重みゼロ・フルグラスボックス音声合成」の足元を支える、**①最新研究（2026年10〜12月）**、**②周辺物理（ポート・ハミルトニアン受動系、鳥の鳴管分岐力学、電磁波Mie散乱計測）**、**③逆問題と直交多項式の純粋数学（Borgの2スペクトル定理・OPUC Verblunsky定理・時変ラティス発散反例）**、**④形式証明（Coq / Lean 4 / Frama-C / Z3 SMT）** の体系的まとめです。

対応する実行可能な数学証明書エンジンは `src/formal_dsp_proofs.mjs`（および `test/formal_dsp_proofs.test.mjs`）として実装済みです。

## 1. 2026年秋〜12月の最新・周辺研究マップ

| 発表時期 | 著者・所属・出典 | 領域 | 核心の発見と `TTS-LABO` との接続 |
| :--- | :--- | :--- | :--- |
| **2026年12月2日** | Tong, Hao, Ju & Xin ([Preprints Dec 2026](https://www.preprints.org/frontend/manuscript/73dbe18a8e21fd2e8363fd2b353b2b14/download_pub)) | **Lean 4 形式検証** | `Lean 4.34.1 + Mathlib` 上で1次IIR再帰フィルタの閉形式定理・構造保存コンパイル等価性を機械検証。 |
| **2026年11月18日** | Bernd J. Kröger (RWTH Aachen, [arXiv:2611.22499](https://arxiv.org/html/2611.22499v1)) | **位相調音ジェスチャ** | 音節から調音運動への変換を角度位相（単一頭子音 $54^\circ$、二重頭子音第2動作 $33.8^\circ$）で記述。ただし論文内で「位相数値はまだ経験的仮置きで定量適合は今後の課題」と明記——Astra `Solo 02` は既に往復帯域誤差で定量適合済み！ |
| **2026年10月16日** | Sam Kirkham et al. (Lancaster大, [arXiv:2610.23456](https://arxiv.org/abs/2610.23456)) | **3モード舌形状力学** | 36話者・1,687発話の超音波舌計測から、わずか**3個の全体形状モード（3-PC）**＋線形減衰点アトラクタ $\ddot{\mathbf{x}} = -\mathbf{K}(\mathbf{x}-\mathbf{x}^*) - \mathbf{B}\dot{\mathbf{x}}$（固有角周波数 $22.5\text{–}28.5\text{ rad/s} \approx 3.6\text{–}4.5\text{ Hz}$）で `0.00–0.14 mm` 精度を実証。 |
| **2026年9月改訂** | Blandin, ..., Peter Birkholz et al. ([arXiv:2604.19362v3](https://arxiv.org/abs/2604.19362)) | **電磁波声道散乱** | `1–6 GHz` 電磁波が頭部・声道を透過する際の Mie 散乱行列が `/a, i, u/` の口形と直接相関することを実証（口内センサ不要の非接触声道計測への布石）。 |
| **2025年8月 / 2026年1月** | Risse, Thomas Hélie & Fabrice Silva (IRCAM & CNRS LMA, [hal-05222840](https://hal.science/hal-05222840v1)) | **Port-Hamiltonian 発声** | 喉頭流体・声帯組織・声道壁・唇1次ハイパス放射・人間制御の間の**電力収支（Power-Balance / Passivity）**を厳密保存する準1次元ポート・ハミルトニアン自励発声系を構築。 |
| **2025年4月〜2026年7月** | Gabriel Mindlin, Ana Amador & Coen Elemans ([Phil. Trans. R. Soc. B](https://www.researchgate.net/publication/380803384_Response_of_wild_songbirds_to_songs_synthesized_with_a_low-dimensional_model)) | **鳥の鳴管（Syrinx）超低次元分岐力学** | 気嚢圧と筋張力の**2変数常微分方程式**を Bogdanov-Takens / SNIC 分岐近傍で動かすだけで、野生の鳥が本物と誤認する複雑な音節とバイフォニック倍音が重みゼロで創発。 |

## 2. グラスボックスDSPを支配する3大数学定理

### 定理A：Borg の2スペクトル一意性定理（1946）と偶コサイン不可視ヌル空間
1次元 Webster ホーン方程式は $\psi = \sqrt{A(x)}\,p$ の変換でシュツルム・リウヴィル固有値問題 $-\psi'' + q(x)\psi = \lambda \psi$ に帰着します。
スウェーデンの数学者 **Göran Borg (1946)**（および音声への応用として Schroeder 1967, Mermelstein 1967, Gopinath & Sondhi 1970）が証明した通り、**1つの境界条件（声門閉・唇開）の固有値列＝フォルマント周波数 $(F_1, F_2, F_3, \dots)$ だけでは声道断面積 $A(x)$ は数学的に一意に定まりません**。
なぜなら、一様管に対する対数断面積の偶コサイン摂動 $\delta \ln A(x) = \varepsilon \cos(2m\pi x/L)$ は、1次摂動において全てのフォルマント周波数を $0\text{ Hz}$ しか動かさない**音響的ヌル空間（不可視変形）**に属するからです（`verifyBorgEvenCosineNullSpace` で44区間厳密伝達関数上でも感度比5%未満であることを機械検証済み）。
したがって、
- 俺らの `formantsTo44CellAreas` が**奇コサイン基底 $\cos((2m-1)\pi x/L)$ のみ**で逆射影しているのは、Borg の不定性ヌル空間を直交除去する厳密な**最小ノルム・ゲージ固定**であり、
- 一意な実断面まで確定させたい場合は、①唇閉鎖時の第2スペクトル（駆動点インピーダンスの零点列）を足すか、②最小位相条件つき PARCOR 反射列（`Wakita 1973`）を使う必要があります。

### 定理B：OPUC Verblunsky の定理（Schur 1917 / Barry Simon）
音響管の反射係数列 $\{r_0, \dots, r_{S-1}\} \in (-1, 1)^S$ は、単位円上の直交多項式（OPUC）の **Verblunsky 係数**と全単射をなします。したがって「全ての反射係数が $|r_i| < 1$」であることは、①全断面積 $A_i > 0$ が正で物理的に潰れていないこと、②全極伝達関数の全極が単位円内部 $|z| < 1$ にあること（Schur-Cohn / Jury 条件）、③スペクトル密度が正定値であることと**完全同値**です。

### 定理C：時変 Kelly-Lochbaum 管のパラメトリック発散反例と、電力正規化直交散乱による無条件リアプノフ受動性
固定（LTI）では安定な $|r_i| < 1$ の標準4乗算／1乗算 Kelly-Lochbaum 管も、**断面積 $A_i(n)$ を時間変化（LTV）させると波動インピーダンス変化に伴うパラメトリック励振が起き、外部入力ゼロ・損失ゼロでも $\ell_2$ 波動エネルギーが増폭・発散し得ます**（Dasgupta et al.; Julius O. Smith; Kurt Werner DAFx-20 — `witnessUnnormalizedTimeVaryingEnergyGrowth` で2倍以上のエネルギー増幅反例を構成済み）。
これに対し、透過係数 $g_i(n) = \sqrt{1 - r_i(n)^2}$ を持つ**電力正規化直交散乱行列** $\Theta_i(n) \in O(2)$（$\Theta_i^\top \Theta_i = I_2$）を用いると、蓄積エネルギー $V(n) = \sum_{i=0}^{S-1}(\tilde{R}_i[n]^2 + \tilde{L}_i[n]^2)$ が離散リアプノフ関数となり、**どれほど急激に口の形 $A_i(n)$ を動かしても毎サンプル厳密に $V(n+1) - V(n) \le E_{\text{in}}(n) - E_{\text{out}}(n)$（無条件受動・パチパチ音ゼロ！）**が成り立ちます。

## 3. DSP形式証明の最前線と `TTS-LABO` の独自ポジション

1. **実装安全性の形式証明（Inria / Paris-Saclay / Lyon 学派：Coq `Flocq`, Frama-C `Wp`, Lean 4, Faust）**：
   - Gallois-Wong, Sylvie Boldo & Thibault Hilaire による Coq 形式化、および Anastasia Volkova らの **Worst-Case Peak-Gain（WCPG）定理** $\|y\|_\infty \le \|h\|_{\ell_1} \|u\|_\infty$ は、「与えられたIIRフィルタが固定／浮動小数点丸め誤差のもとで絶対にオーバーフローやリミットサイクル暴走を起こさない上限」を機械証明します（`proveBiquadSchurCohnAndWcpg` に幾何級数尾部上限つきで実装済み）。
2. **発声運動軌道の存在・非存在の形式証明（Astra `Bridge 01 / 02` Z3 SMT `unsat` 証明）**：
   - 世界の既存形式検証が「固定フィルタの数値誤差境界」に集中しているのに対し、`TTS-LABO` の Astra が Z3 SMT で行った**「量子化コードブック解像度・運動滑らかさ上限・音響帯域誤差上限の連立制約に対する `sat / unsat` 判定」**は、**音声コーデックのビット配分と調音運動則の整合性を定理証明器で直接裁く世界でも類を見ないアプローチ**です。
