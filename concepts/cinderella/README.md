# Project Cinderella — ガラスの靴仮説 (`concepts/cinderella/`)

**「人間が声を聞いたとき、何が変わると違う声に聞こえ、何を変えても同じ声に聞こえるのか。」**  
**What transforms a voice into a different auditory object, and what transformations leave the perceived voice invariant?**

`core` ブランチ上で、ブラックボックス重み 0 Byte・録音素材 0 Byte の純粋な数理モデルと自己反証実験により「ガラスの靴（耳の不変条件・客体分離境界・愛嬌吐息と汚濁ノイズの境界）」を特定する長期研究拠点です。成功した物差しだけでなく、**「どの物理量・どの初期定式化では人間の耳を説明できなかったか（棄却・破綻した仮説 全24件）」** を一切消さずに研究資産として蓄積します。

## 現在地（Round 6 / `v0.6.0-core`：広音域 Boersma `NCCF`・Licklider 基音欠落仮想ピッチ・`2*F0` 倍波フラッター撃墜・`1.55x` 音節変調ろれつ検出・時間反転自己反証）

| 段階 | 状態 | 実装・記録先 | 到達内容 |
| :--- | :---: | :--- | :--- |
| **第1段階：過去実験の発掘** | 完了 | [`FINDINGS.md`](./FINDINGS.md) §1 | 全ブランチから聴感と物理指標が乖離した 4象限（かわんねー／構造盲点／過研磨紙筒／愛嬌ある破綻）を体系化 |
| **第2段階：数理モデル探索** | 第6周完了 | [`HYPOTHESES.md`](./HYPOTHESES.md) | 12軸複合仮説（`H8-v2` 広音域 `85..640 Hz` Boersma `NCCF`＋`1*F0 vs 2*F0` 直交変調比＋Licklider 仮想ピッチ残差、`H9-v2` 基音欠落対応シルク結合、`H11-v1` 時間反転検知、`H12-v1` `2.5–10.5 Hz` 音節変調＆F0スパン）を確立。敗北した仮説 **24件** を完全保存 |
| **第3段階：積極的反証実験** | 第6周完了 | [`experiments/run_stage1_to_3.mjs`](./experiments/run_stage1_to_3.mjs), [`experiments/run_stage5_synergy.mjs`](./experiments/run_stage5_synergy.mjs), [`experiments/run_stage6_frontiers.mjs`](./experiments/run_stage6_frontiers.mjs) | `150 Hz` `H2` 優勢 `2*F0` 偽ロック反証（`0.845 → 0.048`）、`490 Hz` 高音ソプラノ半減救済（`244.9 → 489.8 Hz`）、`H1 === 0` 基音欠落での `1*F0` ロック（`0.955`）、単音声 1D 時間矢 4方式の自己反証と `0.002 dB MAE` 時間反転撃墜、`1.55x` 早口音節溶解（`0.1268 → 0.0297`）を 100% 再現 |
| **第4段階：機械の耳＆全エンジン解剖** | v0.6 稼働 | [`ear/glassbox_ear.mjs`](./ear/glassbox_ear.mjs), [`experiments/audit_all_engines.mjs`](./experiments/audit_all_engines.mjs) | リポジトリ内 **全13合成パイプライン** を横断監査し、診断した弱点が実際に 1パラメータ処方や 52B `.koe` 後段結合で治癒することまで実証（`PASS_KAWAII_SILK_FUSED` 5系統） |
| **第5段階：Astra・Neon・分散還元** | 第6便納品 | [`ear/silk_coupler.mjs`](./ear/silk_coupler.mjs), [`ear/batch_triage.mjs`](./ear/batch_triage.mjs), [`HANDOFF_ASTRA.md`](./HANDOFF_ASTRA.md) | 52B `.koe` 無改変のまま小型スピーカー等の基音欠落（`H1 === 0`）や `490 Hz` ソプラノまで自動追従する `H9-v2` シルク結合器と、`1.55x` ろれつ崩壊・時間反転デコイを `REJECT_ARTIFACT` へ自動遮断する `triageBatch` v0.6 を納品 |

## クイックスタート（録音不要・依存パッケージゼロ）

```bash
# Round 6: 2*F0倍波フラッター・490Hzソプラノ・H1=0仮想ピッチ・0dB時間反転・1.55x音節溶解の全反証実験
/usr/local/bin/node concepts/cinderella/experiments/run_stage6_frontiers.mjs

# Round 5: 52B .koe 48kHz シナジー結合器 & kuda ワーブル一点突破・自己反証スイート
/usr/local/bin/node concepts/cinderella/experiments/run_stage5_synergy.mjs

# 全13合成パイプライン横断ブラインド監査マップ
/usr/local/bin/node concepts/cinderella/experiments/audit_all_engines.mjs

# Cinderella 第0〜第3段階 全再現反証スイート
/usr/local/bin/node concepts/cinderella/experiments/run_stage1_to_3.mjs

# M6 + GALLERIA / Astra ループ向け 4区分バッチ選別デモ
/usr/local/bin/node concepts/cinderella/ear/batch_triage.mjs --demo

# Core × Cinderella 全39単体テスト + Stage 1〜6 一括検証
npm run core:all
```

**鉄則**: (1) 失敗した仮説は消さずに残す（現在 **24件** 保存）。(2) 音源バイナリ（`*.wav`, `*.mp4`, `*.koe`）・個人情報・非公開の固有名は一切コミットしない。(3) 途中成果でも随時コミット（自動 push）して並走可能にする。
