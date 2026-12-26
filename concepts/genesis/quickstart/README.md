# Genesis Quickstart — 録音ゼロ・HuBERTゼロ・1コマンド即発声

`orphan`（澄んだクリスタル第一声・`orphan.vessel.json` 約 600 B＋`orphan_crystal.mjs`）× `Operators`（変換）× `LawBook`（`genesis.lawbook.v1` 約 2 KB の記号法則）を束ねた、**ダウンロードしてすぐ鳴る**新生 Genesis パッケージです。

## 解決した 3 つの壁

1. **配布と倫理の壁**: 配布するのは `presets/orphan.vessel.json`・`presets/hidamari.vessel.json`・`presets/default.lawbook.json`（録音 0 B、音素参照表 0 B）と軽量 KOE1 スコアラーのみ。`auditLawBook` と `auditVesselPrivacy` で自動監査します。
2. **依存の壁**: **HuBERT / PyWORLD / C++ コンパイラ / 外部音声ダウンロード / `.venv` すべて不要**。Node.js 20+ だけで 0.5 秒以内に発声します。
3. **第一声の壁**: 既定ボイス **`orphan`** が最初から **48 kHz・`MIMI 0.1 SOLO = 0`・`Sobriety = 96.1%`・`AirCaress = 89%`・`Cross-Band Link = 0.824 (COHERENT)`** で明瞭に鳴ります。さらに `FS01/132 + Sparkless`（`--voice hidamari` 等）や `AKINA DM02`（`--renderer dm02`）にもそのまま切り替え可能です。

## 使い方

```sh
# 1. そのまま即発声（既定ボイス orphan, fit 不要）
node concepts/genesis/quickstart/cli.mjs say

# 2. 好きな言葉・声のブレンド・因果トレース
node concepts/genesis/quickstart/cli.mjs say "こんにちは、じぇねしすです！" --voice orphan:0.65+yorukaze:0.35 --trace

# 3. 既存オペレータ声（hidamari / FS01）や DM02 で描画
node concepts/genesis/quickstart/cli.mjs say --voice hidamari
node concepts/genesis/quickstart/cli.mjs say --voice akina_mc --renderer dm02

# 4. 自分のローカル WAV から HuBERT/PyWORLD なしで器と規則を抽出
node concepts/genesis/quickstart/cli.mjs fit /path/to/voice.wav --kana "さくらがさく" --name my_voice

# 5. 録音ゼロの耳モードで規則を自己発見
node concepts/genesis/quickstart/cli.mjs discover --mode ear --rounds 4 --out /tmp/ear.lawbook.json

# 6. 単体配布ディレクトリ（poidowl/genesis 互換）を書き出し
node concepts/genesis/quickstart/cli.mjs pack /path/to/standalone-genesis
```

オフライン単一 HTML スタジオは [web/index.html](./web/index.html) をそのままブラウザで開いて使えます。
