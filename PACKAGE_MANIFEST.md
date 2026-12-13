# TTS-LABO Carbon `v0.7.0-carbon` 追加差分パック（v0.4.1-carbon からのオーバーレイ）一覧

`Carbon` ブランチ（`v0.4.1-carbon`）へ重ねる **v0.7.0 差分**です（外部依存ゼロ・学習重み 0 Byte・音声バイナリ 0 Byte）。
既存の `package.json`（`bin` / `scripts`）、`src/index.mjs` の既存エクスポート、`TREASURES.md` の既存内容、レガシーの `src/engines/carbon_koe.mjs` / `test/carbon_koe.test.mjs` はそのまま残し、追記・再エクスポートのみ行っています。
防衛公開書は `main` ブランチの正式版 `DEFENSIVE_PUBLICATION.md`（38 KB）を正とし、このパックには含めません。

## 1. 差分ファイル一覧（全 28 ファイル）

### ドキュメント
- `TREASURES.md`（更新）— 既存内容は維持し、§4「2026年グラスボックスDSP先達マップ」・§5「v0.7.0 フルスイート構成」・§5.1「補正メモ」を追記
- `MATH_AND_FORMAL_PROOFS.md` — Borg 2スペクトル定理・OPUC Verblunsky・時変直交散乱受動性・Coq/Lean/Z3 形式証明コデックス
- `ASTRA_BUNSHINKYOKU_HANDOFF.md` — Astra 研究員向け 文心局（`Nice_boat_period`）本番安全統合仕様書（パスは `<path-to-Nice_boat_period_minimal>` プレースホルダ）
- `PACKAGE_MANIFEST.md` — 本ファイル

### ブラウザ単体スタジオ
- `carbon_v070_orchestra_studio.html` — ダブルクリックで動く単体 HTML（ARIS / VocalTrax / バイフォニック切替、WAV 声質憑依、DiffVox、鳥 4 種、物理楽器 4 種）

### Pure-JS モジュール（`src/`）
- `src/carbon_v070_index.mjs` — v0.7.0 モジュールの再エクスポート（`src/index.mjs` から `export *`）。haruko_gap_audit の `measureVowelSobriety` は Flight-SVD 版との衝突回避のため **`measureHarukoVowelSobriety`** として公開
- `src/index.mjs`（更新）— 既存エクスポートを維持し `export * from "./carbon_v070_index.mjs"` を追加
- `src/glassbox_pioneers_2026.mjs` — Convolutional VocalTrax 厳密伝達関数・ARIS 22極2零点デコーダ・GOLF/GAP 倍音谷間計
- `src/haruko_gap_audit.mjs` — シラフ度 × 倍音谷間ギャップ 二重反証ゲート
- `src/astra_koe_aris_bridge.mjs` — かな → Astra 位相 `.koe` → ARIS 日本語 TTS ＆ 16-bit WAV
- `src/vocaltrax_44_japanese.mjs` — 44区間物理音響管の日本語 TTS
- `src/diffvox_mcadams_fx.mjs` — DiffVox 知覚2軸エフェクト
- `src/gfm_iaif_wakita_cloner.mjs` — GFM-IAIF ＋ Wakita 声道断面クローン器
- `src/formal_dsp_proofs.mjs` — 受動性証明書・Schur-Cohn/WCPG・Borg 零空間・Kirkham 3モード
- `src/avian_syrinx_mindlin.mjs` — Mindlin 双分岐鳴管 ＋ 12区間直交気管 ＋ OEC 共鳴器
- `src/physical_instruments.mjs` — 尺八・クラリネット・金管・チェロ ＆ 声道トークボックス

### テスト（`test/`、`node --test`）
- `test/carbon_v070_full.test.mjs`, `test/glassbox_pioneers_2026.test.mjs`, `test/formal_dsp_proofs.test.mjs`, `test/bio_instruments_proofs.test.mjs`

### Lean 4（`lean/`）
- `lean/GlassBoxCoreZeroDep.lean`（外部パッケージ不要・`lean` 単体で通る）、`lean/GlassBoxMathlib.lean`、`lean/lakefile.lean`

### 純 Rust ＆ 文心局スプールブリッジ（`rust/`, `bunshin/`）
- `rust/Cargo.toml`, `rust/src/lib.rs`, `rust/src/main.rs` — `[dependencies]` 空（`std` のみ）。`cargo test --release` は 3 件（`exact_vocaltrax_matches_recurrent_waveguide` / `bunshinkyoku_casts_pass_dual_falsifier_gate` / `boom_excess_passes_sober_vowels_and_still_flags_pharyngeal_mud`）
- `bunshin/bunshin_spool_bridge.py` — `No Gate, No Spool` アトミック WAV スプーラ。本番ツリーは環境変数 `BUNSHINKYOKU_DIR`（既定 `./Nice_boat_period_minimal`）で指定し、その内側への出力は拒否

## 2. 検証コマンド

```bash
npm test                                   # レガシー test/carbon_koe.test.mjs を除く全 JS テストが緑（carbon_koe は従来から赤）
cd rust && cargo test --release            # 3/3
lean lean/GlassBoxCoreZeroDep.lean         # exit 0（elan の bin を PATH に）
```

※ 旧パックの `sync_to_carbon_branch.sh` は既存の `package.json` / `src/index.mjs` を上書きして既存テストを壊すため同梱していません。
