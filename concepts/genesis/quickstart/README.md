# Genesis Quickstart — 二段構え（Bloody Genesis `2.8.2-operators`）

96 文・**524.25 秒の純合成音声（人間録音 0 秒）**を倍音／息の 2 系統に完全分離して蒸留した本物の `{ U, A, P }` 規則表（[presets/orphan.voicelaws.json](./presets/orphan.voicelaws.json)）を、**Tier 1（読める玄関: Node.js 20+ のみ）**と **Tier 2（極限凝縮＆ネイティブ: 2,933 B 単一 QR 声ゲノム `GVOX v1`・閉ループ微分可能 `GBC v2` VM・任意 `Blood v0.0.23` 音声鍛造＆盲目逆変換＆本番コード直結 5 モデル有界網羅モデル検査）** の二段構えで提供する Genesis パッケージです。

## 解決した壁

1. **配布と倫理の壁**: 配布するのは純 JS / 純 Blood コードと、人間録音 0 秒・純合成由来の `orphan.voicelaws.json`、`orphan.gvox.txt`、`orphan.vessel.json`、`hidamari.vessel.json`、`default.lawbook.json` のみ（WASM 0 B、人間録音 0 B、ニューラル重み 0 B）。
2. **依存の壁**: **Tier 1 に必要なのは Node.js 20 以上だけ（`npm install` 不要）**。**WASM / HuBERT / PyWORLD / C++ コンパイラ / 外部音声ダウンロード / `.venv` すべて不要**で即座に発声します。
3. **`Sparkless` 本気駆動**: 2 系統分離蒸留した `{ U, A, P }` と真の 5 帯域 `ap5` を標準 `FS01`（132 B/10ms）にコンパイルし、無改造の `concepts/genesis/on_air/sparkless.cjs`（またはゼロ GC ネイティブ Blood 実装）で鳴らします。アクセント核マーカー（`'` / `’` / `ꜜ`）とリー代数フロー（`--flow`）もそのまま使えます。
4. **4 本柱のフルコース（`2.8.2-operators`・10/10 数理監査完遂版）**:
   - **代数鍛造所（[../discovery/algebra_forge.mjs](../discovery/algebra_forge.mjs)）**: 厳密 `Z^7` 物理・音声次元型検査（`1.0 * err + vel` や `1.0 * tau + isNucleus` を即遮断）・Union-Find＋合同閉包 `EGraph` 等価飽和・共線ルール統合・マクロ演算子自動発明・全引数連鎖律つき区間演算＋Clarke 双対分枝限定法による公理自動証明（`bell`/`clamp`/`step` の全スロット微分と `sin(16πx)` 等の格子罠も厳密判定）。
   - **`GBC v2` 閉ループ微分可能バイトコード VM（[../discovery/bytecode.mjs](../discovery/bytecode.mjs)）**: 32 bit 固定長レジスタ命令 VM 上で 75 ステップ閉ループ ODE / 音声セグメントの前向き双対感度を厳密伝播し、2D Armijo 直線探索・条件ガード `when`・交叉・リング移住・`EGraph` 逆コンパイルを実行。
   - **リー代数接空間 `VesselFlowOp`（[../operators/vessel_flow.mjs](../operators/vessel_flow.mjs)）**: `log`/`exp`/リー括弧/3 次 BCH、シリアライズ可能な群 AST による `then`/`inverse`/`scale(k)` 完全可逆保存、時間変化フロー `say --flow`、盲目 PCM 接空間抽出。
   - **ネイティブ `Blood v0.0.23`（[blood/](./blood/) / [blood_bridge.mjs](./blood_bridge.mjs)）**: ゼロ GC Sparkless、`std.tasks` 多島並列 `GBC v2` 鍛造（`Z^4` 次元検査＋Armijo 双対勾配降下）、盲目 WAV 逆変換 `Phi^-1`、本番関数を直接網羅実行する 5 モデル有界網羅モデル検査（BFS 安全検査＋Tarjan 終端 SCC ライブロック活性検査＋ミューテーション反証ゲート）。

## 使い方

```sh
# 1. Tier 1: Node.js 20+ のみで即発声・リー代数フロー・因果トレース
node concepts/genesis/quickstart/cli.mjs say
node concepts/genesis/quickstart/cli.mjs say "こんにちは、じぇねしすです！" --voice orphan:0.6+yorukaze:0.4 --flow whisper_attack:0.6+warm_sigh:0.4 --trace

# 2. Tier 1: 代数簡約・マクロ演算子発明・公理証明
node concepts/genesis/quickstart/cli.mjs discover --domain coupled_oscillator --rounds 5 --simplify --invent-algebra --out out/dynamics.lawbook.json --out-algebra out/dynamics.algebra.json

# 3. Tier 2: 単一 QR 声ゲノム（2,933 B）で発声・検査・コンパイル・交配
node concepts/genesis/quickstart/cli.mjs say --voice concepts/genesis/quickstart/presets/orphan.gvox.txt
node concepts/genesis/quickstart/cli.mjs genome inspect concepts/genesis/quickstart/presets/orphan.gvox.txt
node concepts/genesis/quickstart/cli.mjs genome breed concepts/genesis/quickstart/presets/orphan.gvox.txt out/other.gvox.txt --mix 0.4 --mutate 0.05 --out out/child.gvox.txt

# 4. Tier 2: GBC v2 微分可能バイトコード進化探索 & E-graph 逆コンパイル
node concepts/genesis/quickstart/cli.mjs bytecode discover --domain coupled_oscillator --rounds 5 --islands 3 --out out/gbc.lawbook.json
node concepts/genesis/quickstart/cli.mjs bytecode discover --domain vocal_operators --mode ear --rounds 4 --islands 3 --out out/gbc-vocal.lawbook.json

# 5. Tier 2 (Blood v0.0.23 導入時): ネイティブ合成・音声/力学多島探索・盲目逆変換・5 モデル形式検証
node concepts/genesis/quickstart/cli.mjs blood status
node concepts/genesis/quickstart/cli.mjs blood verify
node concepts/genesis/quickstart/cli.mjs blood say --out out/bgenesis.wav --no-play
node concepts/genesis/quickstart/cli.mjs blood discover --domain coupled_oscillator --rounds 4 --islands 4 --pop 24 --out out/blood-gbc.lawbook.json
node concepts/genesis/quickstart/cli.mjs blood discover --domain vocal_operators --rounds 4 --islands 4 --pop 24 --out out/blood-vocal.lawbook.json
node concepts/genesis/quickstart/cli.mjs blood invert out/bgenesis.wav --name my_voice --out out/blood-inv.vessel.json
node concepts/genesis/quickstart/cli.mjs blood test

# 6. WAV 適応・監査・単体配布ディレクトリ書き出し
node concepts/genesis/quickstart/cli.mjs fit /path/to/voice1.wav --kana "さくらがさく" --name my_voice
node concepts/genesis/quickstart/cli.mjs inspect concepts/genesis/quickstart/presets/orphan.voicelaws.json
node concepts/genesis/quickstart/cli.mjs pack /path/to/standalone-genesis
```

オフライン単一 HTML スタジオは [web/index.html](./web/index.html) をそのままブラウザで開いて使えます。
