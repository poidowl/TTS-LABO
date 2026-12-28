# TTS — Thinking Theory Synthesis / 思考理論合成（Genesis Cognition）

[ホシ　ノ　ウミ　ヘ](HOSHI_NO_UMI.md)　次の実験で問うこと、いま再現できること、発明と呼ぶ条件。

**[ヒビキの温室　情報のカビ](HIBIKI.md)**　別々に育った二株の「待つ・つつく」を同じ3行で再現した。途中で記憶を一つ替えると反応が割れる。実験室の作り方と、規則表だけで動かす方法。

**[モノナス　モノナシ　ナレリ](NARERI.md)**　同じ七音しか返さないナレリ壱号と、問いを作る TTS。固定順から増えた一勝と、無作為に届かなかった初航海。

**[ツゲル](TSUGERU.md)**　道に迷って受け取った「ミチ」の二文字だけを、次の場面の LLM に手渡す。

**[ウタガウ](UTAGAU.md)**　ワカッタをハンパに戻す。四つの記録を残したまま別の説明を作り、次に何を聞けばよいかを決める。

**[神話をツゲル](SHINWA.md)**　国生みの三語を一問だけ持たせる。札を外すと、さっき避けた間違いをまた選ぶか。

**[アソビ　タメシ](TAMESHI.md)**　国生みの札を12問で試す。正解を壊した三つの検査と、初案が通った検査の使い道。

**[ソクラテスと「ウタガウ」](SOCRATES.md)**　ρ のある動詞に動きは多いか。『クラテュロス』の例を外し、古代ギリシャ語の語彙表で試す。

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

## ほどく ── 同点の解をどう見分けるか

```sh
node concepts/genesis/cognition/cli.mjs hodoku
node concepts/genesis/cognition/cli.mjs hodoku --json
node --test test/genesis_hodoku.test.mjs
```

第一章の補正課題で、見本ではどちらも 115 を返す二つの実装に、次は何を聞くか。
四つの入力を一つずつ変えると、計上済みの基準値を動かしたときだけ 115 と 215 に割れる。
ここまでが候補の予測から得た情報。「計上済みの基準値を再加算しない」という仕様を別途与えて選び、
選んだ後で従来の保留試験に照らす。異なる予測が出ることだけで正誤は決まらない。

`distinguish(candidates, observations, pool, { tol })` は、純粋関数の候補 `{ id, fn }`、観測済みの
`{ x, y }`、試せる入力ベクトルの一覧を受け取る。既知の出力と最大絶対誤差が tol 以内の候補を残す。
入力一覧に対する予測が完全に一致する実装はひとまとめに数え、ID は全件保持する。
予測の最大絶対差が 2 × tol を超える組を最も多く作る入力を返す。同数なら短い入力、次に一覧の先頭を優先する。
観測を一つ加えて再度呼び出せる。候補なしは `contradiction`、残り一本は `unique`、
識別入力ありは `ask`、複数残って質問が作れない場合は `unresolved`。未決着でも候補を捨てず次の入力一覧で再検討できる。
いずれも与えた候補と入力の範囲での判定で、数学的な同値性や知性の尺度は主張しない。

第三章の VM では、`matchingFoldPrograms` が既存の探索順で一致した走査プログラムを列挙する。
既存の `synthesizeFromRawBytecode` は従来どおり最初の解を返す。スカラー式は最長二命令、標本での重複除去と上限は従来どおり。
`inferScanCandidates` には人が「直前の入力か、直前の出力か」という軸と、単位パルスへの二点目の応答を係数候補にする仮定を与える。
任意の入力からの一般的な係数推定には未対応。

実験では、二つの合成系列をそれぞれ長さ 2 の六例で見せ、長さ 2〜4 の単位パルス九本から一つを選ばせる。
長さ 3 で記憶の出どころを識別できても、同じ予測をする初期化二通りは残す。
係数だけを交換し、残った全実装を長さ 7〜30 の各一系列で検査する。正解は別実装の直接畳み込みで計算する。
JSON には見本、質問候補、各実装、選んだ質問への予測と観測、交換後の全検査系列・全出力・誤差を収録。

### 履歴の中身と学習・検証の割り振りをほどく

```sh
node concepts/genesis/cognition/cli.mjs hodoku-history /path/to/A /path/to/B
```

二つのローカルリポジトリから第一章と同じ方法で履歴を読む。採掘器は `git log --all` を使うため、別の枝を取得するだけでも入力が変わる。
比較には独立した clone を使う。worktree 同士は参照を共有する。コマンド自体は取得や書き込みを行わない。

`own` は従来の「四件ごとに一件を検証へ」。`swapped` は共通 ID の所属だけ相手からもらう。
各側のデータ、並び順、片側固有の行の所属は固定する。両側で ID が同じ行を対応付けるため、同じ ID が異なる出来事を指す履歴には不向き。
全四条件で同じ規則抽出とエージェントを動かし、基準値の二重計上課題で規則・手順・選んだ実装・保留試験を記録する。
この診断は履歴の構成に対する感度を調べる。既存の学習手順や規則表は変更しない。

## ヤマトコトバ 0.1　考素を書く

```sh
node concepts/genesis/cognition/cli.mjs yamato 'イワレテ ミレバ ミレバ' --reply=01
node concepts/genesis/cognition/cli.mjs yamato 'ナ「ホ」「ミレバ」 イワレテ ホ ホ' --reply=01 --json
node --test test/genesis_cognition_yamato.test.mjs
node concepts/genesis/cognition/build_yamato.mjs /tmp/yamato.html
```

かな一字、または「ウタガウ」の一語で働きを呼ぶ実験言語。字への割り当てはこの試作用に決めた。日本語の語源説や自然言語解析は含まない。
考素は第一章の `EpistemicOperator` へ渡す。声を記述する AKINA には手を加えない。
ブラウザ実験は最後のコマンドで作ったファイルを開くと、外部通信なしで動く。

### 一手ずつ読む

```
イワレテ ミレバ ミレバ「シ「SO!!」」「シ「まだ」」
```

イで見本を受け取る。ワで最初の見本から一つの値だけ変える問いに絞る。レで候補を照合し、テで途中の状態を記録する。
ミは `distinguish` で問いを一つ選ぶ。直後のレで初めてその答えを観測する。バは候補が一意かを調べる。
ミまでで止めると質問だけが得られる。返答がないレは推測で補わない。答え待ちのまま次のミへ進むと実行を中断する。
同じ入力から先頭から再実行できるので、応答は順に与える。

例題「オレ版」は口調と考えを二つの値で表した四仮説の模型。文と二値の対応は人が用意した。
「どちらも同じなら採用、どちらも違えば不採用」を仮定し、残りの二問を選ぶ。
`--reply` の 1 は採用、0 は不採用。10 は口調、01 は考え、11 はどちらか、00 は両方が必要という候補に至る。
人物や言葉の本質を推定する尺度には使えない。

### 文法と実行

| 音 | 働き |
|---|---|
| イ・レ・テ | 見本の受領・観測の照合・途中記録 |
| ウタガウ | 観測に合う別の説明を追加する。課題が渡す [doubt](UTAGAU.md) を使う |
| ワ・ミ | I 分離・P 探査。これらは実験の候補入力にも作用する |
| ソ・ハ・ヌ・フ | F 反証・B 挟撃・A 除去・H 保留試験 |
| ト・ツ・ヘ | R 捉え直し・C 連動・S 重複除去 |
| ネ・カ・ダ | G 単一指標への偏り・M 黙殺・D 二重計上 |
| ナ「ホ」「ミレバ」 | 手順に名前をつける。名はかな。一音なら以後そのまま書ける |
| ヨ「ホ」 | 名のついた手順を呼ぶ。定義した実行内だけで有効 |
| ユ「ソ」「ト」 | 後ろの節から実行する。ここではト→ソ |
| バ「ソ」「ヘ」 | 一意なら左、未決着・矛盾・回答待ちなら右を実行する。バ単独では判定のみ |
| シ「ことば」 | 文字列を出力する。引用符の入れ子は不可 |

ひらがなも使える。空白・改行・読点・句点を命令の間に置ける。引用符は「 」を使う。
名前の重複、組み込み音の再定義、未定義の呼び出しと再帰は禁止。長さは UTF-16 で 16384 まで。
構文の深さと実行の深さは各32まで、実行は1024手まで。空の節は何もしない。入力から JavaScript を生成しない。

`runYamato(source, task)` で題材を入れ替えられる。task の given は観測済みの {x, y}、pool は選べる x、
candidates は {id, fn} の配列。x と y は有限数の配列で、fn は x を y に変える純粋関数。
同期関数 answer(x) の返り値は y か未回答の null。ホストが提供する関数は信頼できるものだけを使う。
候補を照合する絶対許容差 tol の既定値は 1e-9。
trace は読み順、state.trace は実行した考素列。state の各値は Carbon の数理モデルの内部値。
ワとミ以外の考素はそのモデルの内部状態だけを更新する。フも検査の実行や外部データの読み出しを行わない。
`result` は観測だけで残った候補を示す。モデルの点数はこの判定に使わない。
