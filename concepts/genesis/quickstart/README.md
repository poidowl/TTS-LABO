# Genesis Quickstart — フル放電 524 秒合成蒸留 × 純 JS `FS01 + Sparkless v2`

96 文・**524.25 秒の純合成音声（人間録音 0 秒）**から 0 フレーム誤差で蒸留した本物の `{ U, A, P }` 規則表（[presets/orphan.voicelaws.json](./presets/orphan.voicelaws.json)・385 KB / gzip 約 72 KB）を、**唯一の純 JS 発声経路 `FS01 (132 B/10ms) + Sparkless v2`** で鳴らす新生 Genesis パッケージです。

## 解決した 3 つの壁

1. **配布と倫理の壁**: 配布するのは純 JS コードと、人間録音 0 秒・純合成由来の `orphan.voicelaws.json`、`orphan.vessel.json`、`hidamari.vessel.json`、`default.lawbook.json` のみ（WASM 0 B、人間録音 0 B、ニューラル重み 0 B）。
2. **依存の壁**: **必要なのは Node.js 20 以上だけ（`npm install` 不要）**。**WASM / HuBERT / PyWORLD / C++ コンパイラ / 外部音声ダウンロード / `.venv` すべて不要**で即座に発声します。
3. **`Sparkless` 本気駆動**: 40 音素 × 7 位相 × 129 ビン包絡・24 文脈効果・7 破裂リリース則・13 ノット上昇/下降韻律・`P.link` 連動を標準 `FS01`（36 帯域シルク息・低次母音追従位相＋黄金角位相分散・無声破裂音アタック／VOT 保護・無声化母音アスピレーション橋渡し・連続無声化ガード・句末マイクロフェザー）にコンパイルし、無改造の `concepts/genesis/on_air/sparkless.cjs` で鳴らします（`MIMI SOLO = 0`・`SOBER_CRISP 100%`・`COHERENT 0.83`・`Air-Caress 90%`・`coreVeto = 0`）。アクセント核マーカー（`'` / `’` / `ꜜ`、例: `あ'め` vs `あめ`）もそのまま使えます。

## 使い方

```sh
# 1. そのまま即発声（既定ボイス orphan, 524s 合成蒸留 FS01 + Sparkless v2）
node concepts/genesis/quickstart/cli.mjs say

# 2. 好きな言葉・声のブレンド・因果トレース
node concepts/genesis/quickstart/cli.mjs say "こんにちは、じぇねしすです！" --voice orphan:0.6+yorukaze:0.4 --trace

# 3. 自分のローカル WAV（1 本 / 複数本 / ディレクトリ）から HuBERT なしで { U, A, P } 規則表と器を適応
node concepts/genesis/quickstart/cli.mjs fit /path/to/voice1.wav /path/to/voice2.wav --kana "さくらがさく|あさひがひかり" --name my_voice

# 4. 追加 WAV を既存の器・規則表に段階反映（continual Bayesian refinement, 生波形 0 B）
node concepts/genesis/quickstart/cli.mjs fit /path/to/more-wavs/ --base out/custom.vessel.json --name my_voice

# 5. 適応済みボイスで発声（--voicelaws 指定時は anchorVessel を自動適用）
node concepts/genesis/quickstart/cli.mjs say "あたらしいこえお、きいてね。" --voicelaws out/custom.voicelaws.json --laws out/custom.lawbook.json

# 6. 監査（人間録音 0 秒 / 生波形 0 B を確認）
node concepts/genesis/quickstart/cli.mjs inspect concepts/genesis/quickstart/presets/orphan.voicelaws.json
node concepts/genesis/quickstart/cli.mjs inspect out/custom.voicelaws.json

# 7. 単体配布ディレクトリ（poidowl/genesis 互換）を書き出し
node concepts/genesis/quickstart/cli.mjs pack /path/to/standalone-genesis
```

オフライン単一 HTML スタジオは [web/index.html](./web/index.html) をそのままブラウザで開いて使えます。
