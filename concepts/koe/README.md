# 声レンダラ — `koe-renderer` (`v0.3.0` / `KOE1`)

`.koe` は、**音声の情報量だけに着目して取り扱うデータ形式**です。「波形」から自由になるために作られました。

> koe はストリーム中の「声としての情報量」を書いてデータにする。んでレンダラがそれを声に書き起こす。

`.koe` は波形（PCM）も、録音サンプルも、声道の管モデルも持ちません。10 ms ごとに「声として聞こえる情報」だけを 52 バイトで書き留めます。それを音に書き起こすのが**声レンダラ**（シンセサイザーではなく）です。

## パイプライン

```
テキスト・抑揚
    │
    ▼
 声リゾルバ ──▶ .koe ──▶ フィルタ / シェーダ（.koe → .koe）──▶ 声レンダラ ──▶ .wav
```

- **声リゾルバ**：テキストや抑揚から `.koe` を解決して書き出す入口（今後つくる部分）。現時点のこのパッケージは、既存の `.wav` を解析して `.koe` にするエンコーダ（`encodeWavToKoe`）を入口として持っています。
- **`.koe`**：声としての情報量だけを書いた中間データ。
- **フィルタ / シェーダ**：レンダラにも元の PCM にも触れず、`.koe` のバイト列を直接変形します（ピッチ、抑揚、声道の長短、高域の傾き、ささやき、話速）。
- **声レンダラ**：`.koe` だけを読んで `.wav` に書き起こします。

外部依存ゼロ・録音 PCM テーブル `0 KB`・ニューラル重み `0 KB`・LPC 不使用の純 JavaScript 実装です。

## 読みと KOE1 フレームを対応付ける（任意・研究用）

1 発話の WAV（30 秒以内）と、その発音に合わせたかなを用意します。教師データ候補の作成時だけ WhisperX の日本語 wav2vec2 を使います。合成・再生は従来の JS で動きます。

Node.js 18+、Python 3.12、ffmpeg を用意し、リポジトリ直下で実行します。初回はモデル（約 1.3 GB）と NLTK データの取得にネット接続が必要です。

```sh
python3.12 -m venv ~/.venvs/koe-align
source ~/.venvs/koe-align/bin/activate
python -m pip install whisperx==3.8.6 transformers==4.57.6
python -m nltk.downloader punkt_tab
python concepts/koe/align_ja.py sample.wav 'あしたはいいてんき' /tmp/koe-example
```

新規フォルダに `voice.koe` と `labels.json` を出力します。既定は CPU。取得済みモデルは `--model /path/to/model` で指定できます。

- `chars` はかな一文字ごとの推定区間（秒）とスコアです。カタカナはひらがなに変換し、空白と一般的な句読点を除きます。小書きかなも一文字です。
- `parseKoeBytes(bytes).frames.slice(c.frame_start, c.frame_end)` で、中心時刻が区間内にあるフレームを取得します。時刻は音素境界を保証せず、10 ms は KOE1 側の刻みです。
- `review_required` はスコア 0.5 未満の文字がある場合の目安です。`low_score_indices` は 0 始まり。隣の文字にもずれが及ぶので発話全体を確認してください。スコアは正解確率ではありません。欠落や時刻の逆転はエラーにします。

## 同梱ファイル構成

- `src/koe_codec.mjs`: `.wav → .koe` エンコーダ（`encodeWavToKoe`）、`.koe` パーサ（`parseKoeBytes`）、`.koe → .wav` 声レンダラ（`renderKoeToWav`）
- `src/koe_shader.mjs`: `.koe` 同士を直接変形するシェーダ（`transformKoeBytes`, `KOE_SHADER_PRESETS`）
- `src/wav_io.mjs`: 8 / 16 / 24-bit PCM および 32-bit Float 対応の RIFF `.wav` 読み書き
- `src/index.mjs`: 統合 ESM エントリポイント
- `cli.mjs`: Node.js コマンドラインツール
- `studio.html`: 完全オフライン動作（外部通信ゼロ・`file://` 直開き可）のブラウザ比較試聴＆ `.koe → .koe` 検証ベンチ。デモ音はすべてブラウザ内で数式から合成したテスト音で、手元の `.wav` / `.koe` の読み込み・ドロップにも対応しています。音声データは同梱していません。
- `test/koe1.test.mjs`: `node:test` による単体・往復・シェーダ・CLI・ヘッダ検証テスト

## `KOE1` バイナリ仕様（`52 Bytes / 10 ms = 5.2 KB/s`）

先頭 `16 Bytes` ヘッダ:

| オフセット | サイズ | 内容 |
| :--- | :--- | :--- |
| `0..3` | `4 B` | `"KOE1"`（ASCII マジック） |
| `4..5` | `2 B` | `version = 1`（`Uint16LE`） |
| `6..9` | `4 B` | `sampleRate`（`Uint32LE`, Hz。`4000〜192000` を受け付けます） |
| `10..13` | `4 B` | `totalSamples`（`Uint32LE`） |
| `14..15` | `2 B` | `hopSamples`（`Uint16LE`, 既定 `10 ms` 相当、`1` 以上） |

以降 `1 フレーム = 52 Bytes`（`100 fps` で `5.2 KB/s`、`24 kHz / 16-bit WAV` 比で約 `89%` 削減）:

| フィールド | サイズ | 内容 |
| :--- | :--- | :--- |
| `f0` | `2 B` | 基本周波数（`Uint16LE`, `1/32 Hz` 単位、`0` = 無声） |
| `attackTilt` | `1 B` | `10 ms` 内の前半/後半 `5 ms` エネルギー比（破裂音 `/p,t,k/` の立ち上がり保持） |
| `shimmer` | `1 B` | 隣接ピッチ周期の振幅揺らぎ |
| `voicedErb[28]` | `28 B` | 蝸牛 ERB 尺度（`70〜10,800 Hz`・28帯域）の有声調波対数振幅（`0.5 dB` 刻み） |
| `lowPhase[8]` | `8 B` | 聴神経位相ロック帯域 `H1〜H8` の声門位相残差（`H9` 以上は声道の最小位相から自動復元） |
| `airErb[12]` | `12 B` | 周期成分を差し引いた非周期「息・ささやき・子音摩擦」残差の蝸牛 ERB 12帯域密度 |

パーサは、ヘッダ未満の短いファイル、`KOE1` 以外のマジック、未対応の `version`、範囲外の `sampleRate`、`hopSamples = 0` をエラーにします。フレームが 0 個の（ヘッダだけの）`.koe` は、宣言された長さの無音として書き起こします。

## CLI クイックスタート（Node.js v18+）

```bash
# 1. 単体テスト実行
npm test

# 2. .wav を .koe (5.2 KB/s) に分解
node cli.mjs encode input.wav voice.koe

# 3. .koe を直接編集（例：かわいさ調整＝声道短縮 + 高域シルク + ピッチ上）
node cli.mjs transform voice.koe cute.koe --preset cute_up

# 4. .koe から .wav に書き起こす
node cli.mjs decode cute.koe output_cute.wav

# 5. ワンライナー往復変換（任意のパラメータ指定）
node cli.mjs roundtrip input.wav output.wav --pitch +5 --tract +1.8 --silk +4.0 --intonation 1.3

# 6. .koe のヘッダ・フレーム数・中央値 f0 などを表示
node cli.mjs inspect voice.koe
```

シェーダの指定：`--preset <name>`、`--pitch <半音>`、`--intonation <倍率>`、`--tract <ERB>`、`--silk <dB>`、`--whisper <0..1 または -1..0>`、`--speed <倍率>`。

## テスト

```bash
npm test        # = node --test test/koe1.test.mjs
```

テストはすべて、テストコード内で数式から生成した合成信号だけを使います。

## ライセンス

MIT License（`LICENSE`）。音声データは同梱していません。
