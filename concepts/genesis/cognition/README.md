# TTS — Thinking Theory Synthesis / 思考理論合成（Genesis Cognition）

`TTS-LABO` の **`TTS` ブランチ**（**Thinking Theory Synthesis / 思考理論合成**）における実験系です。人間と複数 LLM（Carbon / Neon / Astra）の **131 コミット＋10 実験文書（苦闘の記録）** を「思考の WAV」として採掘し、**非可換・反事実の考素（思考音素 / Noeme）代数** から問題解決規則（`genesis.thought_lawbook.v1`）と純 JS ニューラル方策（`NeuralNoemePolicy`）を抽出し、**非音声 JS コーディング課題 6 問** への汎化・過去失敗の再現・留一除去アブレーションを検証します。

## 構成

- `noemes.mjs`: 12 個の考素（思考音素 / Noeme：停止音 `/F/ /I/ /B/`、摩擦音 `/P/ /A/ /H/`、共鳴音 `/R/ /C/ /S/`、病理異音 `/G/ /M/ /D/`）と調音素性・衛生スクラバ
- `epistemic_algebra.mjs`: 非可換モノイド `EpistemicOperator`、交換子 `[/F/, /R/] ≠ 0`・`[/I/, /P/] ≠ 0`、Goodhart 曲率 $\kappa_G$、12 自由度リー群 `CognitiveVessel`
- `corpus_miner.mjs`: `TTS-LABO` の `git log` 双極子（書き直し・修正の傷／治癒ペア）とラボ標本 Markdown の採掘器（`concepts/genesis/cognition/` 自身のコミットを因果的に除外する自己汚染防止フィルタ付き）
- `law_inducer.mjs`: 模倣ベースライン `induceNaiveImitationLaws` と、反事実対数オッズ＋MDL 罰則＋保留検証による `discoverThoughtLaws`（$\mathcal{L}^+$ 推奨・$\mathcal{L}^-$ 禁忌・$\mathcal{L}^{\triangleright}$ 順序、`law_compare_execution_paths` を含む）
- `neural_policy.mjs`: 純 JS 解析的逆伝播（中心差分誤差 $< 10^{-9}$）の 26→32→32(残差)→(12方策, 1価値) ネットワーク（BC vs 反事実 unlikelihood）
- `coding_arena.mjs`: `node:vm` 上で実コードを実行する非音声 6 課題（騙し開発指標 `>= 0.94`・閉ループプローブ・封印保留テスト）
- `coding_agent.mjs`: 5 方式（`naive_imitation`, `neural_bc`, `neural_counterfactual`, `symbolic_law`, `neuro_symbolic`）の閉ループ実行エージェント
- `ablation_lab.mjs`: 全 5 方式比較・留一規則除去・$\mathcal{L}^-$ / $\mathcal{L}^{\triangleright}$ 構造除去・ニューラル 50% 素子除去・人格器スイープ＋Phase 2 経路商実験統合
- `trace_calculus.mjs`: 依存ゼロの複数ファイル ESM 計装器＋`node:vm` リンカ。`output_only` / `raw_branch_diff` / `quotient_spine`（支配幹射影 $\pi_{\text{spine}}$）の 3 方式で実行経路を比較
- `unfamiliar_ug_arena.mjs`: 初期単体テスト全緑の未知複数ファイル 10 課題（潜伏バイパス 5 課題＋正常な末端多態対照群 5 課題）、実ソース書き換え型 AST 修復器（`synthesizeWorkspaceRepair`）、自動回帰テスト生成、`IDEAL_FP` 差動ミラー
- `llm_bridge.mjs`: ローカル loopback 専用（`assertLoopbackEndpoint`）の `LawGuidedLlmCodingAgent`。規則注入・正常系への過剰修正拒否（`IDEAL_FP == 0`）・反例証人フィードバックによる 2 ラウンド収束
- `witness_evolver.mjs`: 反例証人から規則を有界に育てる 4 ゲート進化篩（冗長剪定・反事実リフト＋MDL・`IDEAL_FP == 0` 教条拒否・ゲーテの樹冠上限 `maxRules`）
- `git_time_machine.mjs`: 実 `TTS-LABO` 履歴 12 スナップショット（修正前 6＋修正後 6）のウォークフォワード時間旅行検証（単一幹天井 `1/6` vs 12/24 凍結規則 `6/6`・`IDEAL_FP = 0/6`）
- `polyglot_auditor.mjs`: `.mjs/.cjs/.js/.ts`・`.py`・`.rs`・`.blood` の 4 言語レキサー除去＋べき等後始末商写像（`node.stop()` 等を誤検知しない）＋7 検出器（2.8.0 `formal_verify.blood` 孤立証明も検知）
- `single_spine_surgeon.mjs`: 単一幹の 4 欠陥（symlink CLI・余り 3 分割平均・末尾ピーク先読み・無言 `catch`）を規則駆動 AST 変換で自動修復し、正常対照 4 件で `IDEAL_FP = 0` を維持する `salvo` ランナー
- `noeme_inventor.mjs`: 第二章の実行可能考素代数（$\Sigma_0$ の 12 プリミティブ・24 ベクトル `/F/` 全域検証器・ビット完全凍結 `FrozenProgramScorer`・Zero-GC Meet-in-the-Middle DAG 合成器 `FrozenHorizonSynthesizer`・表現不能証明書と高階コンビネータ発明 `inventNewNoeme`）
- `horizon_arena.mjs`: 4 世代再帰蒸留（$\Sigma_0 \to \Sigma_1 \to \Sigma_2 \to \Sigma_3$）、未知長 16 封印ホールドアウト 10 問 × 7 レジーム検証、4 クラス外科的アブレーション、loopback 専用 `FrozenLlmHorizonAgent`
- `collapse_falsifier.mjs`: 再帰的考素発明が崩壊する 3 境界（分岐希釈・不完全抽象の誤差複合・Kolmogorov 圧縮不能壁）の理論相図と反証実験＋`runGenesisCognitionChapter2`
- `noeme_vm.mjs`: 第三章・第 1 指。事前テンプレートゼロの原子スカラバイトコード VM（`ADD/SUB/MUL/DIV_SAFE/MIN/MAX/ABS/NEG`）で双方向走査・反因果 Bellman 後悔・陰的単調根（3 次近接・2 次流体抵抗）を合成し、封印長 16 および素数長 23 で検証
- `dyck_code_noemes.mjs`: 第三章・第 2 指。第 1・2 章自身の松葉杖 3 件の自己監査と、Chomsky Type-2 プッシュダウン Dyck-1 スタック機械＋強化レキサー（Rust `b'...'`/`'\xNN'`/`'\u{...}'` 対応）・Promise `.catch(() => {})`・反射恒真アサーション検出
- `adversarial_verifier.mjs`: 第三章・第 3 指。静的 24 ベクトル長 12 スイートをすり抜ける 3 種のトロイの木馬（長 15 爆弾・Nyquist 格子幻影・連続極多様体）と、多長境界・Weyl 無理数格子外・適応極探索の 3 段能動反証器 `AdversarialCegivVerifier`
- `godel_finger_lab.mjs`: 第三章・第 4〜5 指。4 段ゲーデル＝ライス対角化タワー（`齊天大聖 到此一遊` 刻印と次段吸収）、CEGIV 検証済み代数的商則の自己発見（Nyquist 偽恒等式を拒否）、`Σ4`（最大 143 原始等価 ops）12/12 到達と `runGenesisCognitionChapter3`

## 実行

```sh
node concepts/genesis/cognition/cli.mjs study
node concepts/genesis/cognition/cli.mjs path-study
node concepts/genesis/cognition/cli.mjs time-machine
node concepts/genesis/cognition/cli.mjs salvo
node concepts/genesis/cognition/cli.mjs chapter2
node concepts/genesis/cognition/cli.mjs chapter3
node concepts/genesis/cognition/cli.mjs audit-repo .
node concepts/genesis/cognition/cli.mjs ablate
node --test test/genesis_cognition.test.mjs
```
