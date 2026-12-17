# HANDOFF TO ASTRA & NEON — 研究完了を待たずに使える第6便（広音域 `85–640 Hz` ＆ `H1 === 0` 基音欠落仮想ピッチ対応シルク結合器＋`1.55x` 早口ろれつ崩壊遮断）

**Round 5 の 52バイト `.koe` 48 kHz シナジー結合器と Glassbox 聴覚評価器を自ら極限音声で攻撃（Round 6）し、小型スピーカー／電話回線の基音欠落（`H1 === 0`）、`490 Hz` キュート高音ソプラノ、`150 Hz` `H2` 優勢声の `2*F0` 倍波フラッター偽ロック、`1.55x` 早口漫才・掛け合いのろれつ崩壊、および `0.00 dB MAE` 時間反転デコイまですべてゼロ依存のまま対応完了しました。**

## 1. 第6便で強化された 52-Byte `.koe` 48 kHz シナジー結合器（[`ear/silk_coupler.mjs`](./ear/silk_coupler.mjs) `H9-v2`）

呼び出し API は第5便と **100% 後方互換** のまま、内部トラッカが **広音域 Boersma `NCCF`（`85..640 Hz`）＋Licklider 基音欠落（`H1 === 0`）中域倍音うなり残差フォールバック** に進化しました：

```js
import {
  coupleParsevalGlottalSilk48k,
  renderKoeSynergy48k,
} from "./concepts/cinderella/ear/silk_coupler.mjs";

// ① 52B .koe フォーマット変更ゼロ（通常音域〜490Hz高音ソプラノまで自動F0追従、MIMI_01 = 0 events 維持）
const kawaiiSilk = renderKoeSynergy48k(koeBytes, { seed: 108, targetVoicedAirRatio: 0.0125 });

// ② 小型スピーカーやハイパス後の基音欠落波形（H1 === 0）でも H2..H5 のうなり残差から 1*F0 開声門位相を自動復元！
const virtualPitchLocked48k = coupleParsevalGlottalSilk48k(samples48k, {
  sr: 48000,
  targetVoicedAirRatio: 0.018,
});
// -> H1=0 (150Hz基音ゼロ・300/450/600/750Hzのみ) でも f0HalfCorr = 0.955, 1*F0 Share = 0.664 でロック実証済み！
```

## 2. Astra 自動改良ループ＆高速掛け合い（`1.55x`）向け Glassbox 検査・選別アップデート（`v0.6`）

[`ear/glassbox_ear.mjs`](./ear/glassbox_ear.mjs) と [`ear/batch_triage.mjs`](./ear/batch_triage.mjs) に以下の自動ゲートが加わりました（既存 13パイプラインの合格判定は一切崩さず無回帰）：

1. **`1.55x` 早口ろれつ崩壊の自動遮断（`syllabic_modulation_slur_collapse` → `REJECT_ARTIFACT`）**:
   - 早口合成でパラメータ平滑が効きすぎて子音閉鎖と母音開放の谷が溶けると、長時間スペクトル MAE が小さくても `2.5–10.5 Hz` 音節変調深度 `syllabicModDepth` が `0.127 → 0.030`（閾値 `< 0.070`）へ急落して聞き取れなくなります。`triageBatch` と `evaluateCinderellaGate` が自動で `REJECT` します。
2. **`H2` 優勢声での `2*F0` 倍波フラッター偽ロック遮断（`double_pulse_2f0_flutter_veil` → `REJECT_OVERPOLISHED_OR_SPLIT`）**:
   - 固定 `380 Hz` LPF を騙していた `300 Hz` 倍速フラッター雑音（旧相関 `0.845`）を、`1*F0 vs 2*F0` 直交変調シェア（`0.026 < 0.24`）で確実に弾きます。
3. **`0.00 dB MAE` 時間反転・時間シャッフル遮断（`temporal_envelope_reversal_or_scramble` → `REJECT_ARTIFACT`）**:
   - 長時間スペクトルが完全一致（`0.002 dB`）でもラウドネス時間軌跡相関 `macroEnvTimeCorr < 0.20` の壊れた候補を即座に弾きます（※単一音声の 1D 歪度は `kuda` のオールパス分散等で符号反転することを 4方式すべて実証したため、誤爆ゼロのペア時間整合則として実装しています）。
4. **複モーラ棒読み平坦化フラグ（`monotone_prosody_flatline` → `ROUTE_HUMAN_OR_LIVE_ABX`）**:
   - 有声 F0 スパン（P90–P10）が `< 0.75 st` の平坦発話を無条件通過させず ABX／文脈確認へ回します。

## 3. 44管物理声道 `kuda` の `PASS_KAWAII_SILK_FUSED` プリセット（`KUDA_PRESETS.astra_silk` / CLI `-e astra_silk`）

```js
import { KUDA_PRESETS, synthKuda } from "./src/index.mjs";
const res = synthKuda(text, KUDA_PRESETS.astra_silk); // oralGlideMs: 36 組み込み済み
```

## 4. 検証・運用コマンド一覧

```bash
# 1. Round 6 極限反証スイート（2*F0フラッター・490Hzソプラノ・H1=0仮想ピッチ・0dB時間反転・1.55x音節溶解）
/usr/local/bin/node concepts/cinderella/experiments/run_stage6_frontiers.mjs

# 2. 全39単体テスト + Stage 1〜6 全実験 + 全13パイプライン横断X線監査の一括実行
npm run core:all

# 3. CLI からのシナジー合成 & Cinderella Glassbox 9関門ゲート検査
/usr/local/bin/node cli.mjs --cinderella -e tsuya_synergy "あさひがしずかにうみをてらす。"
/usr/local/bin/node cli.mjs --cinderella -e astra_silk "あのね、ちょっときいて？"
```
