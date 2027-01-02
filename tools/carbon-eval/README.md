# carbon-eval — 外部 ASR CER 集計 & MIMI 連携ハーネス

`poidowl/kai` Issue #1197（提案 2・提案 3）向けの 1 コマンド評価基盤。
固定 12 文（`corpus_ja.json`）で Carbon（`aris` / `haruko` / `koe2`）と外部音声（Genesis / VOICEVOX など）を同一条件で並べ、**CER JSON 集計** と `mimi` ブランチ（`concepts/genesis/mimi_phones/`）用の **`mimi_manifest.jsonl` + `mimi_guides/*.json`** を一括生成する。

## 1. オフライン動作確認（CI 既定・モデル重み不要）

```bash
npm run eval:asr -- --backend mock --out /tmp/carbon-asr-mock.json
```

## 2. M6 / GALLERIA での外部 ASR CER 比較

`--compare-dir <name>=<wav_dir>` は `<wav_dir>/<id>.wav`（`s01_vowels.wav` .. `s12_closing.wav`）を読み込み、同じ JSON に並べて採点する。

### faster-whisper

```bash
node tools/carbon-eval/run_asr_cer.mjs \
  --engines aris,haruko,koe2 \
  --compare-dir genesis=/path/to/genesis_wavs \
  --compare-dir voicevox=/path/to/voicevox_wavs \
  --backend faster-whisper --model large-v3 \
  --work-dir /tmp/carbon-eval-work \
  --out /tmp/carbon-eval-whisper.json
```

### Kanaria v1.0（`concepts/bunshin/kanaria_asr_eval.py` 経由）

```bash
KANARIA_MODEL_DIR=/path/to/kanaria node tools/carbon-eval/run_asr_cer.mjs \
  --engines aris,haruko \
  --backend kanaria \
  --work-dir /tmp/carbon-eval-work \
  --out /tmp/carbon-eval-kanaria.json
```

出力 JSON にはシステム別の `kanaMicroCerPct` / `textMicroCerPct` / `bestMacroCerPct` / `exact` と、発話ごとの置換・挿入・削除内訳が入る（かな表記・漢字表記の差が音響エラーに化けないよう両基準を併記）。

## 3. `mimi_phones`（`origin/mimi`）連携

`--work-dir /tmp/carbon-eval-work` を指定すると（`--backend none` でも生成される）、以下にそのまま `mimi_phones` へ渡せるファイルが出力される。

- `/tmp/carbon-eval-work/mimi_manifest.jsonl`（`label_source: "transcript_only"`, `phones: []`）
- `/tmp/carbon-eval-work/mimi_guides/<system>_<id>.json`（かな由来音素列ガイド）

```bash
# mimi ブランチの concepts/genesis 配下で実行（M6 / GALLERIA）
python3 -m mimi_phones listen \
  --bank "$BANK" \
  --wav /tmp/carbon-eval-work/wav/carbon-aris/s02_stops_tokyo.wav \
  --mode align \
  --guide /tmp/carbon-eval-work/mimi_guides/carbon-aris_s02_stops_tokyo.json \
  --out /tmp/mimi-out-s02
```

生成された WAV・JSON・マニフェストはすべて Git 管理外（`/tmp` 等）へ出力し、リポジトリにコミットしない。

## 4. MIMI-Jidou（耳道）ゼロ重み・純物理 DSP バックエンド

外部ニューラル重み・辞書を一切使わず、Node.js 純物理 DSP（`src/mimi_jidou.mjs`）のみで 12 文の自由音素認識・ゼロ教師強制アライメント・12 B/10 ms オウム返し再合成残差（dB）を一括採点する。

```bash
node tools/carbon-eval/run_asr_cer.mjs \
  --engines aris,haruko \
  --backend jidou \
  --out /tmp/carbon-eval-jidou.json
```

DEV 12 文は調整・診断用。封印 held-out は `heldout_ja.json` / `heldout_speakers.json` / `heldout.lock.json` にあり、調整スクリプトから読んではならない。

```bash
# DEV + 封印 held-out のかな CER / 音素 PER（ブートストラップ 95% CI）
npm run jidou:split

# vendor した Carbon v1.5 を同じハーネスで採点する（認識器ロジックは変更しない）
node tools/carbon-eval/run_jidou_split_eval.mjs \
  --jidou-module concepts/jidou/v15/mimi_jidou.mjs --out /tmp/jidou-v15.json
node tools/carbon-eval/run_jidou_split_eval.mjs \
  --jidou-module concepts/jidou/v15/mimi_jidou.mjs --strict-12b --out /tmp/jidou-v15-strict12b.json
```

## 5. Ear-SINDy（候補規則ライブラリ + 疎選択）

手置き閾値の代わりに、読める聴覚候補を大量に列挙してデータで削る試作。学習は DEV / 新規合成文のみ。held-out は事前登録後に一度だけ採点する。

```bash
npm run earsindy:train
npm run earsindy:dev
```

