# Genesis Quickstart — 2 系統分離 524 秒合成蒸留 × 純 JS `FS01 + Sparkless v2` × 多ドメイン法則発見

96 文・**524.25 秒の純合成音声（人間録音 0 秒）**を倍音／息の 2 系統に完全分離して 0 フレーム誤差で蒸留した本物の `{ U, A, P }` 規則表（[presets/orphan.voicelaws.json](./presets/orphan.voicelaws.json)）を、**唯一の純 JS 発声経路 `FS01 (132 B/10ms) + Sparkless v2`** で鳴らし、さらに声・非音声を問わず「規則を発見し実行に移す」多ドメイン発見エンジンを同梱した Genesis パッケージです。

## 解決した 4 つの壁

1. **配布と倫理の壁**: 配布するのは純 JS コードと、人間録音 0 秒・純合成由来の `orphan.voicelaws.json`、`orphan.vessel.json`、`hidamari.vessel.json`、`default.lawbook.json` のみ（WASM 0 B、人間録音 0 B、ニューラル重み 0 B）。
2. **依存の壁**: **必要なのは Node.js 20 以上だけ（`npm install` 不要）**。**WASM / HuBERT / PyWORLD / C++ コンパイラ / 外部音声ダウンロード / `.venv` すべて不要**で即座に発声します。
3. **`Sparkless` 本気駆動**: 2 系統分離蒸留した `{ U, A, P }` と真の 5 帯域 `ap5` を標準 `FS01`（声勢ヒステリシス・凹型内転ウエスト調整・非対称声門閉鎖位相・生きた休止フロア・36 帯域シルク息・低次母音追従位相＋黄金角位相分散・破裂音アタック／VOT 保護・無声化アスピレーション橋渡し・連続無声化ガード）にコンパイルし、無改造の `concepts/genesis/on_air/sparkless.cjs` で鳴らします。アクセント核マーカー（`'` / `’` / `ꜜ`、例: `あ'め` vs `あめ`）もそのまま使えます。
4. **電子ボイトレオウムからの脱却**: 零 `eval` 記号 AST・残差相関誘導の連言/交互作用テンプレート合成・因果アブレーション枝刈りを備え、音声（`vocal_operators`）だけでなく非音声の 2 自由度台車＋振り子制御（`coupled_oscillator`）でも反証ゲート通過規則を自律発見・実行できます。

## 使い方

```sh
# 1. そのまま即発声（既定ボイス orphan, 524s 2系統分離蒸留 FS01 + Sparkless v2）
node concepts/genesis/quickstart/cli.mjs say

# 2. 好きな言葉・声のブレンド・因果トレース
node concepts/genesis/quickstart/cli.mjs say "こんにちは、じぇねしすです！" --voice orphan:0.6+yorukaze:0.4 --trace

# 3. 自分のローカル WAV（1 本 / 複数本 / ディレクトリ）から HuBERT なしで { U, A, P } 規則表と器を適応
node concepts/genesis/quickstart/cli.mjs fit /path/to/voice1.wav /path/to/voice2.wav --kana "さくらがさく|あさひがひかり" --name my_voice

# 4. 追加 WAV を既存の器・規則表に段階反映（continual Bayesian refinement, 生波形 0 B）
node concepts/genesis/quickstart/cli.mjs fit /path/to/more-wavs/ --base out/custom.vessel.json --name my_voice

# 5. 適応済みボイスで発声（--voicelaws 指定時は anchorVessel を自動適用）
node concepts/genesis/quickstart/cli.mjs say "あたらしいこえお、きいてね。" --voicelaws out/custom.voicelaws.json --laws out/custom.lawbook.json

# 6. 多ドメイン法則発見（音声 quickstart 耳直結 / 非音声 coupled_oscillator）と実行
node concepts/genesis/quickstart/cli.mjs domains
node concepts/genesis/quickstart/cli.mjs discover --domain vocal_operators --mode quickstart --rounds 4 --out out/qs.lawbook.json
node concepts/genesis/quickstart/cli.mjs discover --domain coupled_oscillator --rounds 5 --out out/dynamics.lawbook.json
node concepts/genesis/quickstart/cli.mjs run out/dynamics.lawbook.json

# 7. 監査（人間録音 0 秒 / 生波形 0 B を確認）
node concepts/genesis/quickstart/cli.mjs inspect concepts/genesis/quickstart/presets/orphan.voicelaws.json
node concepts/genesis/quickstart/cli.mjs inspect out/custom.voicelaws.json

# 8. 単体配布ディレクトリ（poidowl/genesis 互換）を書き出し
node concepts/genesis/quickstart/cli.mjs pack /path/to/standalone-genesis
```

オフライン単一 HTML スタジオは [web/index.html](./web/index.html) をそのままブラウザで開いて使えます。
