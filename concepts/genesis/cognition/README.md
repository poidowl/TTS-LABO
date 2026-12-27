# TTS — Thinking Theory Synthesis / 思考理論合成（Genesis Cognition）

`TTS-LABO` の **`TTS` ブランチ**（**Thinking Theory Synthesis / 思考理論合成**）における実験系です。人間と複数 LLM（Carbon / Neon / Astra）の **131 コミット＋10 実験文書（苦闘の記録）** を「思考の WAV」として採掘し、**非可換・反事実の考素（思考音素 / Noeme）代数** から問題解決規則（`genesis.thought_lawbook.v1`）と純 JS ニューラル方策（`NeuralNoemePolicy`）を抽出し、**非音声 JS コーディング課題 6 問** への汎化・過去失敗の再現・留一除去アブレーションを検証します。

## 構成

- `noemes.mjs`: 12 個の考素（思考音素 / Noeme：停止音 `/F/ /I/ /B/`、摩擦音 `/P/ /A/ /H/`、共鳴音 `/R/ /C/ /S/`、病理異音 `/G/ /M/ /D/`）と調音素性・衛生スクラバ
- `epistemic_algebra.mjs`: 非可換モノイド `EpistemicOperator`、交換子 `[/F/, /R/] ≠ 0`・`[/I/, /P/] ≠ 0`、Goodhart 曲率 $\kappa_G$、12 自由度リー群 `CognitiveVessel`
- `corpus_miner.mjs`: `TTS-LABO` の `git log` 双極子（書き直し・修正の傷／治癒ペア）とラボ標本 Markdown の採掘器
- `law_inducer.mjs`: 模倣ベースライン `induceNaiveImitationLaws` と、反事実対数オッズ＋MDL 罰則＋保留検証による `discoverThoughtLaws`（$\mathcal{L}^+$ 推奨・$\mathcal{L}^-$ 禁忌・$\mathcal{L}^{\triangleright}$ 順序）
- `neural_policy.mjs`: 純 JS 解析的逆伝播（中心差分誤差 $< 10^{-9}$）の 26→32→32(残差)→(12方策, 1価値) ネットワーク（BC vs 反事実 unlikelihood）
- `coding_arena.mjs`: `node:vm` 上で実コードを実行する非音声 6 課題（騙し開発指標 `>= 0.94`・閉ループプローブ・封印保留テスト）
- `coding_agent.mjs`: 5 方式（`naive_imitation`, `neural_bc`, `neural_counterfactual`, `symbolic_law`, `neuro_symbolic`）の閉ループ実行エージェント
- `ablation_lab.mjs`: 全 5 方式比較・留一規則除去・$\mathcal{L}^-$ / $\mathcal{L}^{\triangleright}$ 構造除去・ニューラル 50% 素子除去・人格器スイープ

## 実行

```sh
node concepts/genesis/cognition/cli.mjs study
node concepts/genesis/cognition/cli.mjs study --json
node concepts/genesis/cognition/cli.mjs ablate
node --test test/genesis_cognition.test.mjs
```
