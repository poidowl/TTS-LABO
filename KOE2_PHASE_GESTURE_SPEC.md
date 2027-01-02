# `.koe2` — 4-Channel Coupled-Oscillator Phase-Gesture Specification (`TTS-LABO Carbon v0.8.0`)

## 1. 設計思想：なぜ旧 `.koe` (`0..1 -> 1..2` 直列) から 4ch 並走 `.koe2` へ進化させたか

従来の単一レール位相（`phase 0..1` 子音 $\to$ `phase 1..2` 母音）では、時間フリー化には成功していたものの、子音と母音が直列リレー構造になっていたため次の3つの壁（Astra `Solo 01` / `Motion 01` の急所）が残っていました。

1. **子音ノイズの孤立（`Solo 01` の「フ・パ行・ハ行」誤差）**：子音の破裂・摩擦が始まる瞬間に裏側の母音声道がまだ動き出していないため、子音ノイズが母音の色を帯びず「白い砂嵐」として浮いて聴こえる。
2. **音素境界での不自然な減速（`Motion 01` で `Stop` が敗北した理由）**：音節を1個ずつ完結させると調音器官の速度がゼロに落ちる。
3. **促音「っ」の無音ブロック化**：本来の日本語促音は「無音の空白」ではなく、**後続子音の閉鎖ジェスチャ（CLO）と開放ジェスチャ（REL）の逆位相競合バネが強まることで閉鎖保持角が自然伸長した物理現象**である。

## 2. `.koe2` の3層物理数理アーキテクチャ

### 第1層：蔵本型・分割ジェスチャ競合振動子リング（C-Center & 促音定理）
母音計画振動子 $\theta_V \equiv 0^\circ$ を基準とし、子音の閉鎖開始（`CLO`）と開放（`REL`）を次の結合微分方程式で緩和させます（`solveCoupledMoraPhaseRing`）：

$$\dot{\theta}_{\text{CLO}} = K_{\text{CV}}\sin(\theta_V - \theta_{\text{CLO}}) + K_{\text{CR}}\sin(\theta_{\text{REL}} - \theta_{\text{CLO}} - \pi)$$
$$\dot{\theta}_{\text{REL}} = K_{\text{CV}}\sin(\theta_V - \theta_{\text{REL}}) + K_{\text{CR}}\sin(\theta_{\text{CLO}} - \theta_{\text{REL}} - \pi)$$

対称平衡 $\theta_{\text{CLO}} = -\phi,\; \theta_{\text{REL}} = +\phi$ における厳密解（`lean/GlassBoxCoreZeroDep.lean` にて形式証明済み）：

$$\cos(\phi) = \frac{K_{\text{CV}}}{2 K_{\text{CR}}}, \qquad \Delta\theta_{\text{CLO}\to\text{REL}} = 2\arccos\!\left(\frac{K_{\text{CV}}}{2 K_{\text{CR}}}\right)$$

- **単子音 CV（$K_{\text{CR}} = K_{\text{CV}}$）**：$\cos(\phi) = \tfrac{1}{2} \implies \phi = 60^\circ,\; \Delta\theta = 120^\circ$（母音開始点 $0^\circ$ を中心に $-60^\circ$ と $+60^\circ$ に自動整列する C-Center 平衡）。
- **促音「っ」融合モーラ（$K_{\text{CR}} = 2.15 K_{\text{CV}}$）**：$\cos(\phi) = \tfrac{10}{43} \implies \Delta\theta \approx 153.1^\circ$ へ閉鎖保持角が連続的に自動伸長。
- **Kröger (2026/11) 次モーラ先行トリガ**：各モーラ振動子は $360^\circ$ 完了を待たず $\theta_{\text{trig}} \approx 245^\circ$ で次モーラの振動子を起動し、モーラ間の運動を時間的にオーバーラップさせる。

### 第2層：Kirkham & Strycharczuk (2026/10) 非対称3モード舌形状アトラクタ
舌全体の高次元形状を3つの直交主成分モード $\mathbf{q} = [q_1, q_2, q_3]^\top$（前後進・高低アーチ・舌尖/唇丸め）で表し、2.5 ms 刻み（`E24A` 境界分解能）で2階減衰点アトラクタを時間積分します（`stepKirkhamAsymmetric3Mode`）：

$$\ddot{q}_m = -\omega_m^2 (q_m - q_m^*) - 2\zeta_m \omega_m \dot{q}_m \quad (m = 1, 2, 3)$$

- **母音形成・閉鎖フェーズ**：臨界減衰近傍 $\zeta_{\text{clo}} = [0.70, 0.68, 0.78],\; \omega_{\text{clo}} = [23.0, 22.7, 27.3]\text{ rad/s}$（オーバーシュートなし）。
- **子音開放（リリース）フェーズ**：不足減衰 $\zeta_{\text{rel}} = [0.34, 0.27, 0.36],\; \omega_{\text{rel}} = [29.5, 26.0, 31.0]\text{ rad/s}$（鋭い破裂・開放トランジェント）。

### 第3層：4チャンネル並走駆動 ＆ 声道色づき子音乱流・東京方言高母音無声化
1. **`Ch1 VOCALIC`**：$\theta = 0^\circ$ で子音と同時に起動。子音開放時点ですでに目標母音へ約 40〜65% 到達済み。
2. **`Ch2 ORAL_CONSTRICTION`**：閉鎖減衰・破裂バースト・摩擦ジェットを駆動。乱流ノイズは風ガード（340 Hz HPF）後に**同時進行中の母音 F2/F3 共鳴管を通過**して色づくため、「フ」「パ行」「ハ行」が母音へ自然に溶け込む。
3. **`Ch3 VELOPHARYNGEAL`**：撥音「ん」が1手先の子音調音点を先読みして `[m]` (880 Hz) / `[n]` (1060 Hz) / `[ɲ]` (1160 Hz) / `[ŋ]` (1240 Hz) の反共振零点を連続開閉。
4. **`Ch4 GLOTTAL`**：無声子音に挟まれた非アクセント高母音 `/i, u/`（例：「きっぷ」の `き`）で、3モードの舌は `/i/` を調音したまま声門開大（Abduction）だけを保持し、自然な東京方言の**母音無声化**を実現。

## 3. 実装メモ（`v0.8.0-carbon` 補正）

- **口蓋化 CCV（きゃ・しゃ・ちゃ・ぴゃ）**：C1（閉鎖）と口蓋グライド C2 は、どちらも V と同相（ψ = 0）、互いに逆位相（ψ = π、同強度 $K_{\text{CC}} = 1.15\,K_{\text{CR}}$）。系は V = 0° について鏡映対称なので、$(\theta_{C1} + \theta_{C2})/2 \to 0^\circ$ が $K_{\text{CC}}$ にも初期値にも依らず成り立ち（C-center 不変性）、平衡は $\cos\phi = K_{\text{CV}} / (2 K_{\text{CC}})$。破裂の解放はグライド開始と一致するため REL は別振動子にしない。
- **解放タイミング**：子音の解放膝はリングの REL 位相、すなわちモーラ内角度 $\theta_{\text{local}} = \Delta\theta$（単子音 120°、促音 ≈153°）。
- **コアーティキュレーション計測**：`progressAtRelease` は、先行母音ターゲット V1 から当モーラ母音ターゲット V2 への軸への射影（V1→V2 遷移の完了率）。
- **シラフ監査**：静止した母音核（F0/F1/F2/F3 の相対変動 < 3.5 %、無声化・鼻音・子音なし）を最大 3 モーラ選び、中央値の判定を `audit` に採用。重心ドリフトは倍音 $k F_0$ 上で測定。静止核が無い発話は `INCONCLUSIVE_NO_STEADY_NUCLEUS`（PASS ではない）。
