# Genesis Quickstart — 純 JS `FS01 + Sparkless`・WASM ゼロ・1 コマンド即発声

`orphan`（`orphan.vessel.json` 約 760 B）× `Operators`（変換）× `LawBook`（`genesis.lawbook.v1` 約 2.5 KB の記号法則）を、**唯一の純 JS 発声経路 `FS01 (132 B/10ms) + Sparkless v2`** で束ねた、ダウンロードしてすぐ鳴る新生 Genesis パッケージです。

## 解決した 3 つの壁

1. **配布と倫理の壁**: 配布するのは純 JS コードと `presets/orphan.vessel.json`・`presets/hidamari.vessel.json`・`presets/default.lawbook.json` のみ（WASM 0 B、録音 0 B、音素参照表 0 B）。`auditLawBook` と `auditVesselPrivacy` で自動監査します。
2. **依存の壁**: **WASM / HuBERT / PyWORLD / C++ コンパイラ / 外部音声ダウンロード / `.venv` すべて不要**。Node.js 20+ だけで即座に発声します。
3. **発声経路の統一**: 黄金角位相分散・高域位相ドリフト・非線形 F1/F2 スマイル・980 Hz 反ホンク・3.2 kHz 艶・4.8 kHz シルク減衰を標準 `FS01` パケット生成（[fs01_vocalizer.mjs](./fs01_vocalizer.mjs)）に統合し、無改造の `concepts/genesis/on_air/sparkless.cjs` で鳴らします（`MIMI 0.1 SOLO = 0`・`SOBER_CRISP`・`Cross-Band Link = COHERENT`）。

## 使い方

```sh
# 1. そのまま即発声（既定ボイス orphan, FS01 + Sparkless v2, fit 不要）
node concepts/genesis/quickstart/cli.mjs say

# 2. 好きな言葉・声のブレンド・因果トレース
node concepts/genesis/quickstart/cli.mjs say "こんにちは、じぇねしすです！" --voice orphan:0.65+yorukaze:0.35 --trace

# 3. 自分のローカル WAV（1 本 / 複数本 / ディレクトリ）から器と規則を抽出
node concepts/genesis/quickstart/cli.mjs fit /path/to/voice1.wav /path/to/voice2.wav --kana "さくらがさく|あさひがひかり" --name my_voice

# 4. 追加 WAV を既存の器に測地線上で段階反映（continual refinement）
node concepts/genesis/quickstart/cli.mjs fit /path/to/more-wavs/ --base out/custom.vessel.json --name my_voice

# 5. 録音ゼロの耳モードで規則を自己発見
node concepts/genesis/quickstart/cli.mjs discover --mode ear --rounds 4 --out /tmp/ear.lawbook.json

# 6. 単体配布ディレクトリ（poidowl/genesis 互換）を書き出し
node concepts/genesis/quickstart/cli.mjs pack /path/to/standalone-genesis
```

オフライン単一 HTML スタジオは [web/index.html](./web/index.html) をそのままブラウザで開いて使えます。
