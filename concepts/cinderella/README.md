# Project Cinderella — ガラスの靴仮説 (`concepts/cinderella/`)

**「人間が声を聞いたとき、何が変わると違う声に聞こえ、何を変えても同じ声に聞こえるのか。」**  
**What transforms a voice into a different auditory object, and what transformations leave the perceived voice invariant?**

`core` ブランチ上で、ブラックボックス重み 0 Byte・録音素材 0 Byte の純粋な数理モデルと自己反証実験により「ガラスの靴（耳の不変条件・客体分離境界・愛嬌吐息と汚濁ノイズの境界）」を特定する長期研究拠点です。成功した物差しだけでなく、**「どの物理量・どの初期定式化では人間の耳を説明できなかったか（棄却・破綻した仮説 全18件）」** を一切消さずに研究資産として蓄積します。

## 現在地（Round 5 / 52-Byte KOE1 48 kHz シナジー結合器実証 ＋ 44管 `kuda` 一点突破実証）

| 段階 | 状態 | 実装・記録先 | 到達内容 |
| :--- | :---: | :--- | :--- |
| **第1段階：過去実験の発掘** | 完了 | [`FINDINGS.md`](./FINDINGS.md) §1 | 全ブランチから聴感と物理指標が乖離した 4象限（かわんねー／構造盲点／過研磨紙筒／愛嬌ある破綻）を体系化 |
| **第2段階：数理モデル探索** | 第5周完了 | [`HYPOTHESES.md`](./HYPOTHESES.md) | 10軸複合仮説（`H9-v1` LR4 オールパス相補 Parseval 開声門シルク結合＋`H10-v1` 声道面積補間適正窓含む）を確立。敗北した仮説 **18件**（自己反証含む）を完全保存 |
| **第3段階：積極的反証実験** | 第5周完了 | [`experiments/run_stage1_to_3.mjs`](./experiments/run_stage1_to_3.mjs), [`experiments/run_stage5_synergy.mjs`](./experiments/run_stage5_synergy.mjs) | 自説 `H9-v0a`（リング乱数位相ドリフト説）の積極的自己反証、`1 - LP^4` 低域漏れ・非正規化差分の反証、`kuda` 過平滑バーコード境界（`55 ms` vs `36 ms`）を 100% 再現 |
| **第4段階：機械の耳＆全エンジン解剖** | v0.4 稼働 | [`ear/glassbox_ear.mjs`](./ear/glassbox_ear.mjs), [`experiments/audit_all_engines.mjs`](./experiments/audit_all_engines.mjs) | リポジトリ内 **全10合成エンジン／KOE1シェーダ** を横断監査し、診断した弱点が実際に 1パラメータ処方で治癒することまで実証 |
| **第5段階：Astra・Neon・分散還元** | 第5便納品 | [`ear/silk_coupler.mjs`](./ear/silk_coupler.mjs), [`ear/batch_triage.mjs`](./ear/batch_triage.mjs), [`HANDOFF_ASTRA.md`](./HANDOFF_ASTRA.md) | 52B `.koe` を 1ビットも変えずに **`medianD = 2.54` ＆ `f0HalfCorr = 0.763`** を同時達成する `renderKoeSynergy48k` と `kuda` `PASS_KAWAII_SILK_FUSED` 処方（`oralGlideMs: 36`）を納品 |

## クイックスタート（録音不要・依存パッケージゼロ）

```bash
# Round 5: 52B .koe 48kHz シナジー結合器 & kuda ワーブル一点突破・自己反証スイート
/usr/local/bin/node concepts/cinderella/experiments/run_stage5_synergy.mjs

# 全10合成エンジン・KOE1シェーダ横断ブラインド監査マップ
/usr/local/bin/node concepts/cinderella/experiments/audit_all_engines.mjs

# Cinderella 第0〜第3段階 全再現反証スイート
/usr/local/bin/node concepts/cinderella/experiments/run_stage1_to_3.mjs

# M6 + GALLERIA / Astra ループ向け 4区分バッチ選別デモ
/usr/local/bin/node concepts/cinderella/ear/batch_triage.mjs --demo

# Core × Cinderella 反Goodhart単体テスト（5/5 PASS）
/usr/local/bin/node --test test/core_blindspots.test.mjs
```

**鉄則**: (1) 失敗した仮説は消さずに残す。(2) 音源バイナリ（`*.wav`, `*.mp4`, `*.koe`）・個人情報・非公開の固有名は一切コミットしない。(3) 途中成果でも随時コミット（自動 push）して並走可能にする。
