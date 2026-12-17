# Core × Cinderella (`v0.6.0-core`): なぜ LLM は TTS づくりに不向きなのか — 構造的10大盲点・反証墓標24件・全13パイプライン統合拠点

**ブランチ目的 (`core`)**:  
「LLM や単純なスペクトル平均損失に音声合成（TTS）を最適化させると、数値スコアだけ満点を出して人間の耳には壊れた音・別客体に分裂した音・生気のない紙筒音・倍速フラッター・ろれつ崩壊を量産する」——この根本課題に対し、**蝸牛・基底膜の物理数理モデル（10大盲点スイート＋12複合仮説）、敗北・自己反証した仮説の完全保存（24件）、全13合成パイプラインのブラインド横断解剖、52バイト `.koe` 無改変 48 kHz シナジー結合器（基音欠落 `H1=0` 仮想ピッチ対応）、および 10カード20モード実聴スタジオ**を 100% 外部依存ゼロ・録音バイナリゼロで統合したフラグシップ研究ブランチです。

## 0. コア資産マップ

- **10軸反Goodhart盲点スイート**: [`../../src/core_blindspots.mjs`](../../src/core_blindspots.mjs)
- **Cinderella Glassbox 4区分聴覚評価器 (`v0.6`)**: [`../cinderella/ear/glassbox_ear.mjs`](../cinderella/ear/glassbox_ear.mjs)
- **52-Byte `.koe` 48 kHz LR4 Parseval 開声門シルク結合器 (`H9-v2` / `H1=0` 仮想ピッチ対応)**: [`../cinderella/ear/silk_coupler.mjs`](../cinderella/ear/silk_coupler.mjs)
- **M6＋GALLERIA・Astra 自動ループ用 4区分バッチ選別器**: [`../cinderella/ear/batch_triage.mjs`](../cinderella/ear/batch_triage.mjs)
- **全13合成パイプライン横断ブラインド解剖マップ**: [`../cinderella/experiments/audit_all_engines.mjs`](../cinderella/experiments/audit_all_engines.mjs)
- **Round 6 極限自己攻撃＆反証スイート**: [`../cinderella/experiments/run_stage6_frontiers.mjs`](../cinderella/experiments/run_stage6_frontiers.mjs)
- **棄却・自己反証された仮説の墓標（全24件・削除禁止）**: [`../cinderella/HYPOTHESES.md`](../cinderella/HYPOTHESES.md)
- **二層粘膜＋開声門シルク救済対応・9関門統一品質ゲート**: [`../../src/unified_gate.mjs`](../../src/unified_gate.mjs)
- **ブラウザ実聴＆基底膜ロック監査スタジオ（10カード・20モード `-19.0 dBFS` 厳密一致）**: [`./index.html`](./index.html)

## 1. 実証された「LLM-TTS の構造的10大盲点とガラスの靴の数理法則」

1. **時間平均スペクトル MAE の罠**: 中域 (`1.2–3.5 kHz`) 倍音リブ余裕 `>= +3.5 dB` と高域ブレス呼吸分散 `std >= 4.5 dB` を見ないと、帯域平均 MAE `< 0.2 dB` のまま雑音霧と定規ノイズ床に化ける。
2. **トークナイザ脳のデジタル真空バーコード vs 物理破裂音 VOT 識別 (`H2-v2`)**: 音節間の無音切断はパクパク開閉音を生む一方、本物の無声破裂音 `/p, t, k/` 閉鎖は直後 `+10〜30 ms` に高域 VOT バースト（`hiDb - lowDb >= -7.5 dB`）を伴う。
3. **F0 周期数を見ないミリ秒固定子音フロア**: `162 Hz` 低音話者の `1.55x` 早口で子音 `54 ms` 固定は母音を `4.5 周期` に餓死させる。`40 ms` Conformer 下限を守りつつ `10 ms` を対母音へ等尺返還して救済する。
4. **下流 EQ 化粧による上流運動骨格の偽装と声道面積補間窓 (`H10-v1`)**: 物理分岐声道管 `kuda` では `oralGlideMs = 18 ms` が長母音ワーブル（`0.771`）を生み、`55 ms` は高速子音遷移を過平滑ノッチ化する。生理的舌体慣性に一致する **`36 ms`（`astra_silk`）** が両欠陥を同時にゼロにする。
5. **1サンプル加速度スパイク (`acc > 0.22`) と 100 Hz フレーム境界火の粉**: フレーム RMS で 1/240 に薄まるクリックと 10 ms 境界位相不連続。
6. **単一 F0 整数倍音モデルからの低域吹かれこぼれ**: `200–1450 Hz` 準周期成分を雑音箱へ逃がすとマイク吹かれ音になる（H1 比 `<= -36 dB` 必須）。
7. **レイリー位相スペックル L1 過研磨罠**: 5 ms フレーム L1 最小化は確率的気流を殺して紙筒プラスチック音（$D_{\text{aud}} < 1.55$）を生む。60 ms 蝸牛エネルギー積分と因果前方時間マスキング（5〜75 ms）で評価せよ。
8. **周期・非周期の共通運命マクロ境界分裂 (`H3-v1b`)**: 長時間 MAE `0.06 dB` でも残差境界が `>= 25 ms` 遅れると声と息が 2客体に分裂する。
9. **2 kHz 基底膜復調と 1D 躍度 $f^3$ パラドックス (`H_CARESS_RAW` & `H9-v2`)**: 全帯域 1D 3階差分は $f^3$ 重みゆえに紙筒音 `karui` (`75.3%`) を優遇しシルク吐息を誤棄却する。2.4 kHz LR4 オールパス相補分割＋Parseval 開声門結合により、52B `.koe` 無改変で `medianD = 2.65` と `f0HalfCorr = 0.77` を両立する。
10. **広音域 Boersma `NCCF`・Licklider 基音欠落（`H1=0`）仮想ピッチ・`2*F0` 倍波フラッター・`1.55x` 音節溶解・`0 dB MAE` 時間反転の罠 (`H8-v2`, `H11-v1`, `H12-v1`)**: 固定 `380 Hz` LPF を騙す `2*F0` 倍波フラッターを直交変調シェア（`< 0.24`）で撃墜し、`H1 === 0` でも中域倍音うなり残差から `1*F0` 開声門ロック（`0.955`）を復元し、平均スペクトル不変のまま崩れる `1.55x` 早口音節溶解（`syllabicModDepth < 0.070`）と `0.002 dB MAE` 時間反転（`macroEnvTimeCorr < 0.20`）を完全遮断する。

## 2. ワンコマンド全検証

```sh
# 全39単体テスト + Cinderella Stage 1〜6 反証実験 + 全13パイプライン横断X線監査を一括実行
npm run core:all

# CLI から Glassbox 9関門聴覚検査・シナジー音声合成を直接実行
node cli.mjs --cinderella -e tsuya_synergy "あさひがしずかにうみをてらす。"
node cli.mjs --cinderella -e astra_silk "あのね、ちょっときいて？"
```
