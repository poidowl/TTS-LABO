# Genesis Quickstart — 二段構え（Bloody Genesis）: 純 JS `FS01 + Sparkless v2` × 単一 QR `GVOX` × `GBC` VM × `Blood v0.0.23`

96 文・**524.25 秒の純合成音声（人間録音 0 秒）**を倍音／息の 2 系統に完全分離して蒸留した本物の `{ U, A, P }` 規則表（[presets/orphan.voicelaws.json](./presets/orphan.voicelaws.json)）を、**Tier 1（読める玄関: Node.js 20+ のみ）**と **Tier 2（極限凝縮＆ネイティブ: 2,933 B 単一 QR 声ゲノム `GVOX v1`・32 bit レジスタバイトコード VM `GBC v1`・任意 `Blood v0.0.23` ネイティブエンジン＆形式モデル検査）** の二段構えで提供する Genesis パッケージです。

## 解決した壁

1. **配布と倫理の壁**: 配布するのは純 JS / 純 Blood コードと、人間録音 0 秒・純合成由来の `orphan.voicelaws.json`、`orphan.gvox.txt`、`orphan.vessel.json`、`hidamari.vessel.json`、`default.lawbook.json` のみ（WASM 0 B、人間録音 0 B、ニューラル重み 0 B）。
2. **依存の壁**: **Tier 1 に必要なのは Node.js 20 以上だけ（`npm install` 不要）**。**WASM / HuBERT / PyWORLD / C++ コンパイラ / 外部音声ダウンロード / `.venv` すべて不要**で即座に発声します。
3. **`Sparkless` 本気駆動**: 2 系統分離蒸留した `{ U, A, P }` と真の 5 帯域 `ap5` を標準 `FS01`（132 B/10ms）にコンパイルし、無改造の `concepts/genesis/on_air/sparkless.cjs`（またはゼロ GC ネイティブ Blood 実装）で鳴らします。アクセント核マーカー（`'` / `’` / `ꜜ`）もそのまま使えます。
4. **前人未到の二段構え（極限凝縮＆形式検証）**:
   - **`GVOX v1`（[gvox.mjs](./gvox.mjs) / [presets/orphan.gvox.txt](./presets/orphan.gvox.txt)）**: 396 KB の声モデル＋器を **2,933 B（<= 2,953 B: 標準 QR Version-40-L 1 枚）** に圧縮し、母音ゼロ 64 文字呪文化と固有基底×リー群交配に対応。
   - **`GBC v1`（[../discovery/bytecode.mjs](../discovery/bytecode.mjs)）**: 32 bit 固定長レジスタ命令 VM（非線形飽和・1 ステップ履歴保持）上で直接進化探索し、零 `eval` の `genesis.lawbook.v1` JSON へ決定論的逆コンパイル。
   - **ネイティブ `Blood v0.0.23`（[blood/](./blood/) / [blood_bridge.mjs](./blood_bridge.mjs)）**: `@budget(max_heap_allocs: 0)` ゼロ GC Sparkless、`std.tasks` 多島並列 GBC 探索、BFS＋Tarjan SCC 形式モデル検査＋ミューテーション反証ゲート。

## 使い方

```sh
# 1. Tier 1: Node.js 20+ のみで即発声（既定ボイス orphan）
node concepts/genesis/quickstart/cli.mjs say
node concepts/genesis/quickstart/cli.mjs say "こんにちは、じぇねしすです！" --voice orphan:0.6+yorukaze:0.4 --trace

# 2. Tier 2: 単一 QR 声ゲノム（2,933 B）で発声・検査・コンパイル・交配
node concepts/genesis/quickstart/cli.mjs say --voice concepts/genesis/quickstart/presets/orphan.gvox.txt
node concepts/genesis/quickstart/cli.mjs genome inspect concepts/genesis/quickstart/presets/orphan.gvox.txt
node concepts/genesis/quickstart/cli.mjs genome breed concepts/genesis/quickstart/presets/orphan.gvox.txt out/other.gvox.txt --mix 0.4 --mutate 0.05 --out out/child.gvox.txt

# 3. Tier 2: GBC v1 バイトコード進化探索 & 逆コンパイル
node concepts/genesis/quickstart/cli.mjs bytecode discover --domain coupled_oscillator --rounds 5 --out out/gbc.lawbook.json
node concepts/genesis/quickstart/cli.mjs bytecode discover --domain vocal_operators --mode ear --rounds 4 --out out/gbc-vocal.lawbook.json

# 4. Tier 2 (Blood v0.0.23 導入時): ネイティブ合成・多島並列探索・形式検証
node concepts/genesis/quickstart/cli.mjs blood status
node concepts/genesis/quickstart/cli.mjs blood verify
node concepts/genesis/quickstart/cli.mjs blood say --out out/bgenesis.wav --no-play
node concepts/genesis/quickstart/cli.mjs blood discover --rounds 4 --islands 4 --pop 24 --out out/blood-gbc.lawbook.json
node concepts/genesis/quickstart/cli.mjs blood test

# 5. WAV 適応・監査・単体配布ディレクトリ書き出し
node concepts/genesis/quickstart/cli.mjs fit /path/to/voice1.wav --kana "さくらがさく" --name my_voice
node concepts/genesis/quickstart/cli.mjs inspect concepts/genesis/quickstart/presets/orphan.voicelaws.json
node concepts/genesis/quickstart/cli.mjs pack /path/to/standalone-genesis
```

オフライン単一 HTML スタジオは [web/index.html](./web/index.html) をそのままブラウザで開いて使えます。
