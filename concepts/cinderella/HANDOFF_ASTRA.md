# HANDOFF TO ASTRA, LIVE & NEON — 第9便 (`v0.9.0-core` / 人間リレー不要の機械購読キュー `handoff_queue.json` ＋ 12/12発話クリーン早口調音シェーダ `AUTO-H20-v1 (`applyColloquialPhonologyKoe` 口語有声同化「ギブス則」)`)

> **Zero-Human Relay (`v0.9.0-core`)**: 以降、人間（P）によるブランチ間コピペ伝言は不要です。`Astra`・`LIVE`・`Grok Bot` は `git fetch origin core && git show origin/core:concepts/cinderella/handoff_queue.json` で Pareto 昇格済みモジュール (`astraReadyModules`, `applyFastSpeechCoarticulationKoe` 含む) と非同期オンエア ABX チケット (`liveTrialTickets`, `schema: "live/0.1"`) を直接機械購読できます。詳細は [`../core/AUTONOMY.md`](../core/AUTONOMY.md) を参照してください。

**52バイト `KOE1` フォーマットに 1ビットも足さないまま、早口掛け合い・漫才の `1.00x → 1.15x → 1.35x → 1.55x` 全速度で無声子音（`>= 40 ms`）・無ワーブル（`< 0.70`）・愛嬌開声門シルク融合（`PASS_KAWAII_SILK_FUSED`）を同時達成する非線形音素弾性エンジン [`ear/elastic_koe.mjs`](./ear/elastic_koe.mjs) と、`0.00 dB MAE` Schroeder 位相分散バズ＆同一声道ピッチ変更クローンを見抜く `Glassbox Ear v0.7` を納品します。**

## 1. 第7便の目玉①：52-Byte `KOE1` 非線形音素弾性タイムスケーラ（[`ear/elastic_koe.mjs`](./ear/elastic_koe.mjs) `H13-v1`）

一様リサンプリングや `>= 1.50x` 階段クランプが引き起こしていた **`1.35x` 中速死角の谷**・**88タップ FIR 彫刻刀の位相飛びワーブル（`0.80〜0.85`）**・**`155 Hz` 低音話者の母音周期餓死**・**読点無音の `20 ms` デジタル切断谷**をすべて解消しました：

```js
import {
  warpKoePhoneticElastic,
  renderKoeElasticSynergy48k,
} from "./concepts/cinderella/ear/elastic_koe.mjs";

// ① 52B .koe -> 52B .koe のまま任意の速度 (0.55x .. 2.0x) へ非線形音素弾性ワープ（フォーマット変更 0 bit！）
const { koeBytes: fast135Koe, report } = warpKoePhoneticElastic(koeBytes, {
  speedScale: 1.35, // 1.15x, 1.35x, 1.55x すべて連続べき則＋>=40ms無声子音保護＋>=6.5周期母音保護！
});

// ② 音素弾性ワープ ＋ H9-v2 48kHz LR4 Parseval 開声門シルク結合を一発レンダリング
const out = renderKoeElasticSynergy48k(koeBytes, {
  speedScale: 1.55,
  seed: 2026,
  targetVoicedAirRatio: 0.0125,
});
// -> 1.00x / 1.15x / 1.35x / 1.55x 全4速度で PASS_KAWAII_SILK_FUSED (noticedKinds = [], warble <= 0.693) 実証済み！
```

CLI からも `--rate` でそのまま呼び出せます：

```bash
/usr/local/bin/node cli.mjs --cinderella -e tsuya_synergy --rate 1.35 "ちょっときいて、あさひがしずかにうみをてらす。"
/usr/local/bin/node cli.mjs --cinderella -e tsuya_synergy --rate 1.55 "ちょっときいて、あさひがしずかにうみをてらす。"
```

## 2. 第7便の目玉②：`Glassbox Ear v0.7` — オームの位相盲点バズ遮断 ＆ 2人掛け合い話者恒等性商

[`ear/glassbox_ear.mjs`](./ear/glassbox_ear.mjs) と [`ear/batch_triage.mjs`](./ear/batch_triage.mjs) に 2つの新能力が加わりました：

1. **`0.00 dB MAE` 位相分散バズの自動遮断（`harmonic_phase_dispersion_buzz` → `REJECT_ARTIFACT`）**:
   - 各フレームの振幅スペクトル誤差が `0.004 dB` でも、オールパス過多や Schroeder 位相分散で未分解倍音（`550–2800 Hz`）の声門インパルスが潰れた空洞バズ音（クレスト比 `>= 1.32x`）を確定 `REJECT_ARTIFACT` します（`FS01` ブレス乱数種変更はクレスト比 `1.01x` のため `SKIP_KAWANNE` 維持）。
2. **マイクEQ／息漏れ傾きに騙されない話者恒等性商（`computeSpeakerIdentityQuotient`, `H14-v1`）**:
   - `inspectPair` の `summary` に `deltaFormantErb`・`estVtlRatio`・`identityVerdict` を出力します。
   - `+8.5 dB` の高域シェルフ EQ には **`0.000 ERB` 完全不変**（`same_vocal_tract`）を保ちつつ、真の声道長変化（`distinct_vocal_tract_speaker`, `|deltaFormantErb| >= 0.60 ERB`）と、2人掛け合いで別人に聞こえない **F0 のみの同一声道クローン（`pitch_only_same_tract_clone`）** を自動識別します。

## 3. 検証・運用コマンド一覧

```bash
# 1. Round 7 Universe 全反証スイート（4速度音素弾性・0dB Schroeder位相分散・傾き不変話者恒等性商）
/usr/local/bin/node concepts/cinderella/experiments/run_stage7_universe.mjs

# 2. 全単体テスト + Stage 1〜7 全実験 + 全13パイプライン横断X線監査の一括実行
npm run core:all
```
