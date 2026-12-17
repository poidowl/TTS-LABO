# LIVE · 生配信を実験ノートにする音声研究室 / On-Air Reproducible Speech Lab

**「昨日の午前3時、ぬくみの声がよかった。あれ、もう一回」を録音溜め込みゼロで叶える。**  
**Replay that 3 AM voice bit-for-bit from its `.koe` score and hashes — without hoarding recordings.**

`LIVE` ブランチは、24時間自律配信（文心局 / `mini_bunshinkyoku`）を止めずに音声仮説のビルド・分割検算・聞き比べ・反証を回し、**実際に放送で鳴った発話（`manzai_ack: aired`）だけ** を研究台帳に刻む仕組みです。

The `LIVE` branch turns a 24/7 autonomous livestream (`mini_bunshinkyoku`) into a live falsification lab: background workers split experiments and cross-check shared items while the show stays on air, host **Nukumi** switches to candidate voices only on utterance boundaries, and **only confirmed on-air playback (`manzai_ack: aired`)** enters the research ledger.

![LIVE Branch Architecture](./live_architecture.svg)

```mermaid
flowchart TB
  subgraph PLAN["1. 仮説と実験票 / Hypothesis & Ticket"]
    ASTRA["Astra 研究設計 / Research Planner<br/>1箇所だけ変更・予想と反例を宣言<br/>Change 1 factor, pin prediction & counterexample"]
    TICKET["実験票受付 / submit Ticket (JSON)<br/>任意コマンド禁止・素材とコード版をSHA-256固定<br/>No shell exec; pin corpus & code version hashes"]
    EMPTY{"票の残り / Queue?"}
    REPLAY_MODE["再演モード / Explicit REPLAY Banner<br/>過去回を放送（新発見を捏造しない）<br/>Air past runs; never fabricate findings"]
  end

  subgraph WORK["2. 分担計算と重複検算 / Split Workers & Cross-Check"]
    M6W["M6 ワーカー / Worker M6 (e.g. 075, 205)<br/>48kHz KOE1・FS01解体 (slots 10/3/1)・実効次元 D(t)<br/>送出優先で高負荷時は並列数を自動縮小<br/>48kHz synth & D(t); throttle under air load"]
    PCW["PC 独立検算 / Worker PC (e.g. 225, 205)<br/>共通課題 (205) の一致 (maxDelta = 0) と異版混在拒絶<br/>Cross-check shared reading & reject mixed versions"]
  end

  subgraph ONAIR["3. 生配信漫才と発話境界切替 / Live Manzai & Voice Switch"]
    NUKUMI_BASE["司会 ぬくみ（現行安定版）/ Host Nukumi (Stable)<br/>確認文を読む（Lux / ITA CC BY 4.0 出典明示）<br/>Read credited check line in stable voice"]
    DUO["Mac & PC 漫才掛け合い / Manzai Debate<br/>Mac=仮説解説・PC=反例ツッコミ（公開事実のみ）<br/>Mac explains hypothesis; PC probes counterexample"]
    GATE{"候補ビルド・検算判定<br/>Valid & Verified?"}
    NUKUMI_CAND["ぬくみ（発話境界で候補版へ切替）/ Candidate Voice<br/>旧先読みを破棄し同じ確認文→実測結果を報告<br/>Flush stale lookahead; read same line & outcome"]
    NUKUMI_FALL["ぬくみ（安定版のまま継続）/ Fallback to Stable<br/>番組は止めず失敗理由と棄却候補も検索可能に記録<br/>Keep air live; log public reason & rejected rev"]
  end

  subgraph LEDGER["4. 実再生台帳と時刻再現 / Confirmed Ledger & Replay"]
    ACK["実再生確定台帳 / onair_ledger.jsonl (LIVE_MACHINE)<br/>manzai_ack: aired の実再生時刻からのみ追記<br/>鳴り終わったWAVは消し .koe譜面とSHA-256だけ保持<br/>Log only aired clips; discard WAV, keep .koe & hashes"]
    PIN["時刻指定再現 / replay (3 AM Voice Request)<br/>時刻から特定し .koe＋版＋seed で完全再合成＆差分照合<br/>Timestamp lookup; bit-exact .koe resynthesis & diff"]
  end

  ASTRA --> TICKET --> EMPTY
  EMPTY -->|"あり / Has Ticket"| M6W
  EMPTY -->|"枯渇 / Exhausted"| REPLAY_MODE
  M6W <-->|"共通課題検算 / Shared ID Check"| PCW
  M6W --> NUKUMI_BASE
  PCW --> DUO
  NUKUMI_BASE --> DUO --> GATE
  GATE -->|"合格 / Pass"| NUKUMI_CAND --> ACK
  GATE -->|"失敗・計算のみ / Fail or Compute-Only"| NUKUMI_FALL --> ACK
  ACK --> PIN
  ACK -->|"結果と反例を回収 / Collect Outcomes & Counterexamples"| ASTRA
```

## 構成ファイル / Modules (`concepts/live/`)

- [`HANDOFF_CARBON.md`](./HANDOFF_CARBON.md) — `LIVE 0.2` 草案・納品条件 / Initial specification & delivery criteria
- [`DESIGN_CARBON.md`](./DESIGN_CARBON.md) — 48 kHz 正本／24 kHz 送出境界と台帳設計 / 48 kHz score vs 24 kHz air boundary & ledger contract
- [`fs01_d_metric.mjs`](./fs01_d_metric.mjs) — 48 kHz `FS01`（52 B / 10 ms）往復と実効次元 $D(t) = (\sum \lambda)^2 / \sum \lambda^2$ / Pure-JS FS01 codec & effective dimension
- [`live_loop.mjs`](./live_loop.mjs) — `submit` / `worker` / `show` / `replay` 一周エンジン / Minimal reproducible loop
- [`research_show.mjs`](./research_show.mjs) & [`replica_worker.mjs`](./replica_worker.mjs) — Lux 公開コーパス（CC BY 4.0）の `FS01` スロット削減反例実験と M6/PC 分担・共通課題クロスチェック / Credited Lux slot-reduction falsifier & split-worker cross-check
- [`lux_live.py`](./lux_live.py) — Lux 4段階解体ストリーム準備器 / Four-stage Lux dissection streamer
- [`test_live_loop.mjs`](./test_live_loop.mjs) — 納品条件セルフテスト / End-to-end verification (`node concepts/live/test_live_loop.mjs`)
