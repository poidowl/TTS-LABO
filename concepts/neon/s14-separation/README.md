# S14「ﾌﾟｼｭｸｼｬ」7ステム完全加算分離

[`ef66ced`](https://github.com/poidowl/TTS-LABO/commit/ef66ced)（`concepts/astra/trumpet/`）の観察を起点に、`8519dac`（S14 基準）の `decodeDm02` を **7つの直交な線形加算ステム** に厳密分解し、「ﾌﾟｼｭｸｼｬ」の候補成分を位相差や非線形歪みなしで分離・引算・試聴するための再現スクリプト群。

対象発話（既定値）: 「ほしのひかり、すこしずつ、ちかづいてきたよ。」（48 kHz、`3.75 s`、`180,000` samples、`seed = 20260419`）。

## 厳密加算の検証

`8519dac` の `decodeDm02` を作業ツリー非変更のまま Git から読み込み、各線形フィルタ経路を複製して計測した。最大振幅は `0.13622`（`<< 0.78`）で `softClipC1` は厳密に恒等写像となるため、同一の 20 Hz DC ブロッカを通した 7 ステムの総和は原出力に完全一致する。

- `max|instFull - refPcm| = 0.000e+0`
- `max|sum(7 stems) - S14| = 1.008e-8`（`rmsErr = 7.554e-10`）

## 7ステム内訳（原音量基準 dBFS）

| ステム | 物理成分 / 由来 | RMS | >3 kHz | Peak |
|---|---|---:|---:|---:|
| `vt_per` | 純周期声道（声門 LF → 声道）。`ef66ced` の 🍎 / 🦍 と同位置 | -33.66 dB | -65.64 dB | 0.12386 |
| `vt_breath` | 声道内ブレス（`nAsp + nLo + nExh`）＋ `-81.7 dB` 室温フロア | -56.15 dB | -73.41 dB | 0.01281 |
| `cloud_per` | `makeCloudChain` 内の周期成分（`-0.52·eLF`） | -68.14 dB | -71.00 dB | 0.00857 |
| `cloud_noi` | `makeCloudChain` 内の 5.3–6.3 kHz 白色雑音幕（`/i/` で `palLift`） | -64.29 dB | -66.60 dB | 0.01076 |
| `air_noi` | `makeHiAirChain` の 9.0–10.9 kHz エア白色雑音幕 | -69.04 dB | -69.61 dB | 0.00642 |
| `vfric_rel` | 有声摩擦 `vFricOut`（ず・づ）＋リリース破裂パフ `relOut` | -63.15 dB | -65.77 dB | 0.02565 |
| `unv_ola` | Pass 3C の無声子音 100 Hz ランダム位相 STFT OLA | -52.17 dB | -57.05 dB | 0.03402 |

## 主な分離・引算ミックス（原音量基準 dBFS）

| プリセット | 含まれるステム | RMS | >3 kHz |
|---|---|---:|---:|
| S14 原音（全7ステム） | 全7ステム（`s14_full.wav`） | -33.55 dB | -55.25 dB |
| 分離A：ノイズ幕＋有声摩擦パフ | `cloud_noi + air_noi + vfric_rel`（`sep_curtain_vfric.wav`） | -60.10 dB | -62.29 dB |
| 分離B：非声道ノイズ総分離 | `cloud_noi + air_noi + vfric_rel + unv_ola`（`sep_all_non_tract.wav`） | -51.52 dB | -55.91 dB |
| 引算①：S14 − ノイズ幕＆有声摩擦 | `vt_per + vt_breath + cloud_per + unv_ola`（`s14_minus_curtain_vfric.wav`） | -33.56 dB | -56.23 dB |
| 引算②：声道内のみ | `vt_per + vt_breath`（`s14_tract_only.wav`） | -33.62 dB | -64.89 dB |
| 基準：純周期声道のみ | `vt_per`（`stem_vt_per.wav`、`ef66ced` 🍎 / 🦍 同位置） | -33.66 dB | -65.64 dB |

## 検出された主要音素区間（`8519dac` 3.75 s スコア）

- `す /s/`: 1250–1390 ms
- `ず /z/`: 1860–1910 ms
- `つ /ts/`: 2050–2120 ms
- `ち /ch/`: 2430–2500 ms
- `づ /z/`: 2750–2800 ms
- `づいて・い /i/`: 2890–2980 ms

## 再現

Node.js、Python 3、NumPy、SciPy があればローカルで再現できる（Matplotlib は不要）。生成される HTML（`s14_pushukusha_sep.html`）は外部 CDN に依存しない完全オフライン単一ファイルとして出力される。

```sh
OUT_DIR=/tmp/s14-sep-run
node concepts/neon/s14-separation/extract_s14_stems.mjs "$OUT_DIR"
python3 -B concepts/neon/s14-separation/render_s14_sep_spec.py "$OUT_DIR"
python3 -B concepts/neon/s14-separation/build_s14_sep_html.py "$OUT_DIR"
```

出力先 `"$OUT_DIR"` には 4 倍ゲインの 12 本の WAV（`s14_full.wav`、7 本の `stem_*.wav`、4 本の分離/引算ミックス）、`stems_payload.json`、5 段 0–12 kHz スペクトログラム（`s14_pushukusha_sep.png`、`24 ms` Hann / `2 ms` hop / FFT 2048 / magma `[-100, -20]` dBFS）、7ch リアルタイム Web Audio ミキサー付き `s14_pushukusha_sep.html` が書き出される。

### `ef66ced` の配信側スコアとの長さの違いと `--dm02` オプション

本リポジトリ単体の既定実行は `8519dac` の `demon_dm02_resolver.mjs` による合成（`3.75 s`、`180,000` samples）を使う。`ef66ced` が参照した配信側 S14 スコア（`3.54 s`、`169,920` samples）など任意の `.dm02` バイト列を分解する場合は、`--dm02` を渡すとリゾルバをスキップして直接デコード分解できる。

```sh
node concepts/neon/s14-separation/extract_s14_stems.mjs "$OUT_DIR" --dm02 /path/to/score.dm02
```

任意の Git リビジョンやシードを試す場合は `--ref <git_ref>` / `--seed <int>` を指定できる。

## 固定 SHA-256 ダイジェスト（`8519dac` 既定実行時に自動検証）

| 対象 | SHA-256 |
|---|---|
| `neon/dm01/dm02_body_codec.mjs` | `89bf0ad4ee9e9cf06d75e560daf50ea961c0786fd6a3fb7515354a44184991ba` |
| `neon/dm01/demon_dm02_resolver.mjs` | `fb17183f2c61d87258062d2b542403bf8d54bbcfd6fc5543a8a0531f95c40e33` |
| `s14_full.wav`（4× ゲイン） | `b5fe1dd1f590fd19f6e8c826d59591d56f94ea45821d6b84564264292720e8ec` |

生成された WAV・PNG・HTML・JSON はローカルの出力ディレクトリにのみ保存し、Git にはコミットしない。
