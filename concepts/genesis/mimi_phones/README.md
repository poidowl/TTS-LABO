# MIMI (`mimi_phones`) — 独立した診断用音素の耳

Genesis が規則表を作る入口で、日本語 HuBERT CTC の代わりに **追跡可能な DSP と統計・半マルコフ DP** だけで音素候補・区間・代替仮説・保留区間・規則表との食い違いを返す研究用モジュールです。

> **依存分離**: `mimi_phones` 単体は Python 標準ライブラリ + `numpy` + `scipy` だけで動作します。`pyworld`・`onnxruntime`・ニューラル重み・外部ネットワークは使いません。既存の Genesis 規則抽出 (`concepts/genesis/algebra/`) へ接続した場合のみ、後段の音響レーンで従来どおり `pyworld` と Node `bridge.mjs` を使います。

## 入力マニフェスト形式 (`manifest.jsonl`)

1行1発話の JSONL（録音・話者・文・原録音 ID で学習/調整/評価の混入を自動検査）:

```json
{
  "recording_id": "spk1_001",
  "speaker_id": "spk1",
  "sentence_id": "s001",
  "source_recording_id": "raw_001",
  "wav_path": "wav/spk1_001.wav",
  "label_source": "hts_forced_alignment",
  "phones": [
    {"symbol": "sil", "start_sample": 0, "end_sample": 4800},
    {"symbol": "k", "start_sample": 4800, "end_sample": 7680},
    {"symbol": "a", "start_sample": 7680, "end_sample": 13440},
    {"symbol": "sil", "start_sample": 13440, "end_sample": 18240}
  ]
}
```

- 対応 WAV: モノラル PCM16、16 / 24 / 48 kHz（元 WAV 先頭を 0 とする半開区間、末尾の 10 ms 未満余りはパディングせず記録）。
- `label_source` が `transcript_only` の記録は、評価時に精密境界 (`align`) と穴埋め (`hole`) の採点を自動スキップします。

## 4つのモード

| モード | 与えてよいヒント | 目的 |
|---|---|---|
| `free` | WAV のみ（凍結見本は共通） | 初見で何が聴き取れるか・保留/違和感の検出 |
| `span` | 発話区間の両端 | 区間を与えた時の読み |
| `align` | 区間と音素列（内部境界は伏せる） | 境界時刻の推定 |
| `hole` | 区間と1音伏せた列 | 全境界を動かした候補順位と同点数の確認 |

## CLI の使い方

`concepts/genesis` をカレントディレクトリにして実行します（出力先は Git 管理外に置くこと）。

```sh
# 1. 共通見本バンク作成（オプション: --exclude-phone / --exclude-pair）
python3 -m mimi_phones train --manifest "$work/train.jsonl" --out "$work/bank"

# 2. 初見 WAV 推定（--rules に任意の voice.laws.json を渡せる）
python3 -m mimi_phones listen --bank "$work/bank" --wav "$work/clip.wav" --mode free --out "$work/free"

# 3. ガイド付き境界推定 / 穴埋め
python3 -m mimi_phones listen --bank "$work/bank" --wav "$work/clip.wav" --mode align --guide "$work/guide.json" --out "$work/aligned"

# 4. 非重複マニフェスト一括評価
python3 -m mimi_phones evaluate --bank "$work/bank" --manifest "$work/heldout.jsonl" --out "$work/report"

# 5. 別話者適応（適応用と評価用の録音を分離し、provenance を継承）
python3 -m mimi_phones adapt --bank "$work/bank" --manifest "$work/adapt.jsonl" --mode free --out "$work/adapted_bank"

# 6. 文脈パッチ提案（元のバンク・規則表は書き換えない）
python3 -m mimi_phones propose-patch --bank "$work/bank" --manifest "$work/dev.jsonl" --target k --right u --out "$work/patch_ku.json"
```

## 主な出力ファイル

- `mimi.evidence.json` (`mimi_evidence_v1`): 実行情報・依存版・区間ごとの状態 (`known / uncertain / unknown / silence / noise`)・固定区間全候補の内訳 (`shape / onset / periodicity / transition / pitch / duration / context`)・境界可動競合経路・通知 (`unseen_label / unseen_pair / poor_fit / ambiguous / recurrent_pattern`)。未校正の距離や点差は確率と呼びません。
- `events.json`: `status == "known"` の採用区間だけを渡す Genesis 互換形式。保留・未知・休止・雑音をまたぐときは必ず `group` を分け、`mate=null` と算出根拠付き `trust` を記録します。
- `mimi.withheld.json`: 保留区間数・フレーム数、真の休止による分割と保留誘発分割の内訳。
- `mimi.proposals.json` (Genesis `fit --mimi-bank` 時): バンクにあって `voice.laws.json` にない音素・ペアの一覧（非破壊）。

## Genesis への選択式接続（`onnxruntime` 不要）

```sh
cd concepts/genesis/algebra
python3 run.py fit "$wav" "$study" --mimi-bank "$work/bank" --until 59 --holdout 60
python3 run.py verify "$wav" "$study" --mimi-bank "$work/bank"
```

`--model`（従来の HuBERT CTC）と `--mimi-bank` は排他選択で、`--julius` / `--hmm` とは併用できません。任意の `--mimi-rules` を渡すと照合通知を `train/mimi.evidence.json` に併記します。

## テスト（WORLD / ONNX / ネットワーク不要）

```sh
python3 -B -m unittest discover -v -s concepts/genesis/mimi_phones -t concepts/genesis -p 'test_*.py'
```

Genesis 接続試験（`pyworld` あり、`onnxruntime` なし）:

```sh
python3 -B -m unittest -v concepts/genesis/algebra/test_mimi_algebra.py
```

## 3話者の単独耳と多数決を比較

`concepts/genesis` から、話者別の時刻付き学習マニフェスト3本と、未学習の第4話者・台詞の評価マニフェストを指定します。WAV とレポートは Git 管理外に置きます。出力には既存ファイルと異なるパスを指定します。

```sh
python3 -B -m mimi_phones.compare_ears \
  --train "$work/train-a.jsonl" "$work/train-b.jsonl" "$work/train-c.jsonl" \
  --heldout "$work/heldout.jsonl" --out "$work/ear-comparison.json"
```

各耳は同じ評価 WAV を `free` で処理します。採点では参照音素の中央サンプルに重なる `known` 区間を1票とし、同じ音素が2票以上あれば採用します。休止ラベル `sil`、`pau`、`sp` を除いた参照音素を共通分母にし、保留も含めます。この指標は中央時点の一致率です。境界の精度や挿入音は別の指標で評価します。

標準出力は各耳・多数決の正解、誤り、保留と一致率、票割れ（保留と採用が混在する場合を含む）、3耳が同じ音素に誤った件数を集計します。ローカルの JSON には各箇所と3票も記録します。
