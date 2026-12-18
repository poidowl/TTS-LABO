# Core Autonomy Blueprint (`v0.9.0-core`) — 人間（P）をブロッキング・ループから切り離す自律運営憲法

**設計目標**:  
これまで人間（P）が担っていた **① 仮説立案・実装 → ② 破綻検知・試聴選別 → ③ クリーンルーム＆反証保存レビュー → ④ ブランチ間（`core` ⇄ `Astra` ⇄ `LIVE`）伝言リレー → ⑤ `git push` 運用** の5役すべてを機械化し、P が寝ていても別プロジェクトに集中していても `TTS-LABO` が憲法違反ゼロで自己進化し続ける完全自律ループを定義します。

## 1. 人間デカップリング 5 層アーキテクチャ

| 旧・人間依存タスク | 自律代替モジュール (`v0.9.0-core`) | 動作保証と安全弁 |
| :--- | :--- | :--- |
| **① 仮説探索と早口ストレス攻撃** | `src/autonomy/core_autopilot.mjs` (`npm run autopilot`) | 3文 × 4話速 (`1.00x, 1.15x, 1.35x, 1.55x`) 計12発話をメモリ内 (`0` WAV/KOE 書き出し) で自動合成・相互攻撃 |
| **② 耳による破綻検品と選別** | 3関門憲法審判 (`MIMI_01` + 二層 `AIR_CARESS_1D` + `CINDERELLA_GLASSBOX v0.7`) | `AUTO_FALSIFIED` / `AUTO_PRUNED_KAWANNE` / `AUTO_PROMOTED_PARETO_WIN` / `ASYNC_LIVE_ABX_QUEUE` の4値へ自動分岐 |
| **③ 憲法レビュー（反証削除・音源混入防止）** | `tools/constitutional_guard.mjs` (`npm run guard`) | `HYPOTHESES.md` (`>= 37` 件) + SHA-256 ハッシュ連鎖 `autopilot_ledger.json` 改ざん検知、`.wav/.mp4/.koe` バイナリ＆固有名詞・ローカル絶対パス混入の即時遮断、52B `KOE1` 不変検証 |
| **④ ブランチ間コピペ伝言役** | `src/autonomy/repo_bus.mjs` + `concepts/cinderella/handoff_queue.json` | `origin/Astra`・`origin/LIVE`・`origin/LIVE_MACHINE:MACHINE_STATUS.md` を read-only 観測し、`Astra` 向け即戦力モジュールと `LIVE` 向け `live/0.1` 非同期試聴チケットを JSON 公開 |
| **⑤ 手動 push と CI 監視** | `ttslabo-carbon-autopush` + `.github/workflows/ci.yml` | ローカル commit 後 ~120秒で自動 push → GitHub Actions が `[main, core, Carbon, Astra]` 全 push で憲法ガード＋全85テスト＋Stage 1–7 を自動執行 |

## 2. 4値自律ルーティング規則（人間ブロッキング = 0）

すべての候補仮説は 12発話ストレス行列とペア聴覚検査を通り、人間の承認待ちで止まることなく以下の4ルートへ自動振り分けられます：

1. **`AUTO_FALSIFIED`（自動反証・永久保存）**:
   - 12発話中1つでも `MIMI_01`・二層 `AIR_CARESS_1D`・`CINDERELLA_GLASSBOX` を落とした候補、または `0.00 dB MAE` 位相分散バズ等を起こした候補。
   - **失敗も財産**: 消去せず `concepts/cinderella/autopilot_ledger.json` に直前エントリの SHA-256 `chainHash` 付きで永久追記されます。後から1件でも消すと `npm run guard` と CI が即座に失敗します。
2. **`AUTO_PRUNED_KAWANNE`（聴覚零空間の自動剪定）**:
   - 60 ms 同時・前方マスキング閾値未満（`SKIP_KAWANNE`, `maxMaskedMAE < 0.25 dB`）の無意味な微修正。人間の試聴枠も配信枠も一切消費せず自動剪定します。
3. **`AUTO_PROMOTED_PARETO_WIN`（Pareto 優越の自動昇格）**:
   - 全 12/12 発話完全クリーン、話者声道恒等性（`|deltaFormantErb| < 0.25 ERB`）と気息キャラクターを維持したまま、ベースラインのクリーン合格数・早口音節変調深度・ワーブル安定度を厳密改善した候補（例：`AUTO-H16-v1` `applyFastSpeechCoarticulationKoe` が `7/12 → 12/12` へ自動修復）。
   - 即座に `concepts/cinderella/handoff_queue.json` の `astraReadyModules` へ公開されます。
4. **`ASYNC_LIVE_ABX_QUEUE`（非同期オンエア ABX キュー送出）**:
   - 全 12/12 発話で音響破綻ゼロかつ単一客体融合を達成した上で、開声門ハスキー気息比や声道キャラクターを意図的に動かした「好みの領域」の候補（例：`AUTO-H18-ABX`）。
   - `core` ブランチを一切ブロックせず、`handoff_queue.json` の `liveTrialTickets`（`schema: "live/0.1"`）へ非同期チケットとして書き出され、`LIVE` 側の昼枠（`Mac`/`PC`/`ぬくみ`）が任意のタイミングで拾えます。

## 3. 他エージェント（Astra / LIVE / Grok Bot）からのゼロ・リレー購読コマンド

人間がチャットで伝言する必要はありません。どのブランチ・どのマシンからでも以下の1行で最新の昇格モジュールと非同期試聴チケットを取得できます：

```sh
git fetch origin core && git show origin/core:concepts/cinderella/handoff_queue.json
```

## 4. 完全無人運転コマンド（ワンショット／デーモン／cron・launchd）

```sh
# 1. 憲法ガード＋台帳ハッシュ連鎖の読み取り専用ベリファイ（CI 同等）
npm run guard && npm run autopilot:verify

# 2. 新規パラメトリック仮説を 2 件自動生成・12発話反証・憲法ガード通過時のみ自動 commit（push は autopush デーモンが自動実行）
node tools/core_autopilot.mjs --explore 2 --commit

# 3. 30分間隔の常駐無人研究デーモンとして起動（Ctrl-C で停止、または launchd / cron 登録）
node tools/core_autopilot.mjs --daemon --explore 2 --commit --interval-sec 1800
# 4. macOS launchd への30分周期常駐ジョブ登録 / 状態確認 / 解除（ハードコードパスゼロ）
bash tools/install_core_autopilot_launchd.sh --install
bash tools/install_core_autopilot_launchd.sh --status
```
