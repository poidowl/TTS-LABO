# Project Cinderella — ガラスの靴仮説 (`concepts/cinderella/`)

**「人間が声を聞いたとき、何が変わると違う声に聞こえ、何を変えても同じ声に聞こえるのか。」**  
**What transforms a voice into a different auditory object, and what transformations leave the perceived voice invariant?**

`core` ブランチ上で、ブラックボックス重み 0 Byte・録音素材 0 Byte の純粋な数理モデルと自己反証実験により「ガラスの靴（耳の不変条件・客体分離境界・話者恒等性商・愛嬌吐息と汚濁ノイズの境界）」を特定する長期研究拠点です。成功した物差しだけでなく、**「どの物理量・どの初期定式化では人間の耳を説明できなかったか（棄却・破綻した仮説 全32件）」** を一切消さずに研究資産として蓄積します。

## 現在地（Round 7 / `v0.7.0-core`：52B `KOE1` 非線形音素弾性伸縮 `1.00x–1.55x`・オームの位相盲点 Schroeder バズ撃墜・傾き不変話者恒等性商）

| 段階 | 状態 | 実装・記録先 | 到達内容 |
| :--- | :---: | :--- | :--- |
| **第1段階：過去実験の発掘** | 完了 | [`FINDINGS.md`](./FINDINGS.md) §1 | 全ブランチから聴感と物理指標が乖離した 4象限（かわんねー／構造盲点／過研磨紙筒／愛嬌ある破綻）を体系化 |
| **第2段階：数理モデル探索** | 第7周完了 | [`HYPOTHESES.md`](./HYPOTHESES.md) | 15軸複合仮説（`H13-v1` 52B `KOE1` 非線形音素弾性＆円環 `lowPhase[8]` C2緩和、`H14-v1` OLS線形傾き除去フォルマント `ERB` 移動 vs ピッチ変更クローン、`H15-v1` `0.00 dB MAE` 未分解倍音フォルマントクレスト位相分散検出、および `H8-v2`〜`H12-v1`）を確立。敗北した仮説 **32件** を完全保存 |
| **第3段階：積極的反証実験** | 第7周完了 | [`experiments/run_stage1_to_3.mjs`](./experiments/run_stage1_to_3.mjs), [`experiments/run_stage5_synergy.mjs`](./experiments/run_stage5_synergy.mjs), [`experiments/run_stage6_frontiers.mjs`](./experiments/run_stage6_frontiers.mjs), [`experiments/run_stage7_universe.mjs`](./experiments/run_stage7_universe.mjs) | 52B `.koe` 無改変での 4速度（`1.00x/1.15x/1.35x/1.55x`）全合格（`1.35x` 中速死角の消滅）、`0.004 dB MAE` Schroeder 位相分散バズ撃墜（Crest `5.11 → 2.91`、`REJECT_ARTIFACT`）、`+8.5 dB` 高域シェルフに対する `0.000 ERB` 完全不変性と同一声道 `+5 st` ピッチクローンの分離を 100% 再現 |
| **第4段階：機械の耳＆全エンジン解剖** | v0.7 稼働 | [`ear/glassbox_ear.mjs`](./ear/glassbox_ear.mjs), [`experiments/audit_all_engines.mjs`](./experiments/audit_all_engines.mjs) | リポジトリ内 **全13合成パイプライン** を横断監査し、診断した弱点が 1パラメータ処方や 52B `.koe` 音素弾性＋後段シルク結合で治癒することまで実証 |
| **第5段階：Astra・Neon・分散還元** | 第7便納品 | [`ear/elastic_koe.mjs`](./ear/elastic_koe.mjs), [`ear/silk_coupler.mjs`](./ear/silk_coupler.mjs), [`ear/batch_triage.mjs`](./ear/batch_triage.mjs), [`HANDOFF_ASTRA.md`](./HANDOFF_ASTRA.md) | 52B `.koe` に 1ビットも足さずに `1.00x〜1.55x` 全速度で子音 `>= 40 ms`・無ワーブル・愛嬌シルク融合を保つ `renderKoeElasticSynergy48k` と、位相分散バズ・ピッチクローンを識別する `triageBatch` v0.7 を納品 |

## クイックスタート（録音不要・依存パッケージゼロ）

```bash
# Round 7: 4速度52B KOE1非線形音素弾性・0dB MAE Schroeder位相分散・傾き不変話者恒等性商の全反証実験
/usr/local/bin/node concepts/cinderella/experiments/run_stage7_universe.mjs

# Round 6: 2*F0倍波フラッター・490Hzソプラノ・H1=0仮想ピッチ・0dB時間反転・1.55x音節溶解の全反証実験
/usr/local/bin/node concepts/cinderella/experiments/run_stage6_frontiers.mjs

# Round 5: 52B .koe 48kHz シナジー結合器 & kuda ワーブル一点突破・自己反証スイート
/usr/local/bin/node concepts/cinderella/experiments/run_stage5_synergy.mjs

# 全13合成パイプライン横断ブラインド監査マップ
/usr/local/bin/node concepts/cinderella/experiments/audit_all_engines.mjs

# Core × Cinderella 全単体テスト + Stage 1〜7 一括検証
npm run core:all
```

**鉄則**: (1) 失敗した仮説は消さずに残す（現在 **32件** 保存）。(2) 音源バイナリ（`*.wav`, `*.mp4`, `*.koe`）・個人情報・非公開の固有名は一切コミットしない。(3) 途中成果でも随時コミット（自動 push）して並走可能にする。
