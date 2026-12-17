# Project Cinderella — ガラスの靴仮説 (`concepts/cinderella/`)

**「人間が声を聞いたとき、何が変わると違う声に聞こえ、何を変えても同じ声に聞こえるのか。」**  
**What transforms a voice into a different auditory object, and what transformations leave the perceived voice invariant?**

`core` ブランチ上で、ブラックボックス重み 0 Byte・録音素材 0 Byte の純粋な数理モデルと自己反証実験により「ガラスの靴（耳の不変条件・客体分離境界・愛嬌吐息と汚濁ノイズの境界）」を特定する長期研究拠点です。成功した物差しだけでなく、**「どの物理量・どの初期定式化では人間の耳を説明できなかったか（棄却・破綻した仮説 全13件）」** を一切消さずに研究資産として蓄積します。

## 現在地（Round 4 / Glassbox v0.4 + 全10合成パイプライン横断ブラインド解剖完了）

| 段階 | 状態 | 実装・記録先 | 到達内容 |
| :--- | :---: | :--- | :--- |
| **第1段階：過去実験の発掘** | 完了 | [`FINDINGS.md`](./FINDINGS.md) §1 | 全ブランチから聴感と物理指標が乖離した 4象限（かわんねー／構造盲点／過研磨紙筒／愛嬌ある破綻）を体系化 |
| **第2段階：数理モデル探索** | 第4周完了 | [`HYPOTHESES.md`](./HYPOTHESES.md) | 8軸複合モデル（`H2-v2` 破裂音 VOT リリース識別型バーコード検出＋2 kHz 非対称 $H_1^+$ 声門開放ロック含む）を確立。敗北した初期仮説 **13件** を完全保存 |
| **第3段階：積極的反証実験** | 第4周完了 | [`experiments/run_stage1_to_3.mjs`](./experiments/run_stage1_to_3.mjs) | 単一指標破壊音声＋前方マスキング影対照＋82 ms 遡及スプライス＋愛嬌対汚濁 4対照＋1D 躍度 $f^3$ 紙筒パラドックス証明を 100% 再現 |
| **第4段階：機械の耳＆全エンジン解剖** | v0.4 稼働 | [`ear/glassbox_ear.mjs`](./ear/glassbox_ear.mjs), [`experiments/audit_all_engines.mjs`](./experiments/audit_all_engines.mjs) | リポジトリ内 **全10合成エンジン／KOE1シェーダ** を同一物差しでブラインド横断監査し、各エンジンの強みと一点突破の改良箇所を特定 |
| **第5段階：Astra・Neon・分散還元** | 第4便納品 | [`ear/batch_triage.mjs`](./ear/batch_triage.mjs), [`HANDOFF_ASTRA.md`](./HANDOFF_ASTRA.md) | 4区分バッチ選別 CLI/API ＋ **「Neon 24k の $H_1^+$ ロック（`0.571`）× Carbon 48k のシルク次元（`2.448`）」合体処方箋** を納品 |

## クイックスタート（録音不要・依存パッケージゼロ）

```bash
# 全10合成エンジン・KOE1シェーダ横断ブラインド監査マップ
/usr/local/bin/node concepts/cinderella/experiments/audit_all_engines.mjs

# Cinderella 第0〜第5段階 全再現反証スイート
/usr/local/bin/node concepts/cinderella/experiments/run_stage1_to_3.mjs

# M6 + GALLERIA / Astra ループ向け 4区分バッチ選別デモ
/usr/local/bin/node concepts/cinderella/ear/batch_triage.mjs --demo

# Core × Cinderella 9軸反Goodhart単体テスト
/usr/local/bin/node --test test/core_blindspots.test.mjs
```

**鉄則**: (1) 失敗した仮説は消さずに残す。(2) 音源バイナリ（`*.wav`, `*.mp4`, `*.koe`）・個人情報・非公開の固有名は一切コミットしない。(3) 途中成果でも随時コミット（自動 push）して並走可能にする。
