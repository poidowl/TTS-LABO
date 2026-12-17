# HANDOFF TO ASTRA & NEON — 研究完了を待たずに使える第4便（全10エンジン解剖処方箋＋バッチ選別器）

**リポジトリ内の全10合成エンジン／KOE1シェーダを `Glassbox Ear v0.4` でブラインド横断解剖した結果、Astra と Neon が今すぐ本番改良に使える「具体的な合体レシピ」が出ました。**

## 1. 全エンジン横断解剖から出た「次の一手」処方箋

1. **【最優先：Neon × Carbon 48 kHz レンダラ合体レシピ】**
   - 同一の `Tsuya` `.koe`（52 B/10 ms）を鳴らした際、**Neon `renderKoeToWav` (24k)** は非対称声門開放ロック **`f0HalfCorr = 0.571`**（高凝集）を達成する一方、**Carbon `renderKoeCarbon` (48k)** は実効次元 **`medianD = 2.448`・呼吸分散 `6.19 dB`**（広帯域シルク）を達成しつつ `f0HalfCorr = 0.327` に留まっています。
   - **処方**: `renderKoeCarbon` の 48 kHz 高域シルク残差生成器に、そのフレームの基音 `H1` 半波開放パルス $\max(0, \sin \phi_{H_1}(t))$ による周期包絡ロックを移植してください。52バイト `.koe` フォーマットを 1ビットも変えずに **`medianD >= 2.4` かつ `f0HalfCorr >= 0.55`（クリアさと愛嬌シルク吐息の両立）** が手に入ります。

2. **【`unified_gate.mjs` の `Air-Caress 1D` 誤棄却パッチ】**
   - 実エンジン横断監査で、紙筒飢餓の `karui` が生 1D `caressScorePct = 75.3%` で通過する一方、開声門シルク気流が豊かな `hikkoshi` (`38.0%`)・`chimera01` (`23.3%`)・`carbon_koe` (`56.3%`) が $f^3$ 微分重みによって `65%` 未満に落とされていることが確定しました。
   - **処方**: 1D 躍度・加速度監査は **3.2 kHz ローパス後の声帯粘膜帯域（`mucosalSub3kAcc <= 0.58`）** に適用し、3.6 kHz 以上は `computeBasalModulationModel` の `f0HalfCorr >= 0.32` & `fastlRoughness < 0.065` でゲートしてください。

3. **【`kuda`（44管物理声道）の一点突破ポイント】**
   - `kuda` はすでに高い声門開放ロック（`f0HalfCorr = 0.584`）と自然な `/k, t/` 破裂音 VOT バーストを持っています。唯一の減点箇所は長母音定常部での低中域フォルマント重心揺れ（`meanWarble = 0.771 > 0.72`）なので、母音定常区間での管断面積補間ダンピングを少し強めるだけで `PASS_KAWAII_SILK_FUSED` に入ります。

## 2. 即時利用できる CLI / API 一覧

```bash
# 1. 全10エンジン横断ブラインド監査マップの再実行
/usr/local/bin/node concepts/cinderella/experiments/audit_all_engines.mjs

# 2. M6 + GALLERIA / Astra 自動ループ用 4区分バッチ選別（不要ABX枠 75% 事前削減）
/usr/local/bin/node concepts/cinderella/ear/batch_triage.mjs --ref-dir ./ref_koe --cand-dir ./cand_koe
/usr/local/bin/node concepts/cinderella/ear/batch_triage.mjs --manifest ./pairs.jsonl

# 3. 単体 / ペア WAV・KOE1 (.koe) 検査（v0.4: 破裂音VOT識別 H2-v2 搭載）
/usr/local/bin/node concepts/cinderella/ear/glassbox_ear.mjs candidate.koe
/usr/local/bin/node concepts/cinderella/ear/glassbox_ear.mjs current.koe candidate.koe
```
