# dm02-stem-lab — DM02 7ステム完全加算分離ラボ

旧 `neon/dm01` の DM02 描画中に、同じ時間軸で7本の成分を取り出して加算誤差を検査する。成分間には相関があり、直交性は仮定しない。個別 WAV、スペクトログラム、オフラインの Web Audio ミキサーを一括生成する。

**Genesis・AKINA の現行形式を調べる場合** は [voice-trace](../voice-trace/) で同じ発声計画を比較する。こちらの `unv` に対応するステム名は Genesis の `unv_ola`。

```bash
pip install -r tools/dm02-stem-lab/requirements.txt   # numpy + scipy のみ（Matplotlib 不要）

# 既定値（8519dac / 「ほしのひかり、すこしずつ、ちかづいてきたよ。」）
node tools/dm02-stem-lab/run.mjs /tmp/dm02-sep-8519 --ref 8519dac

# 連続時間領域無声エンジン版（9253889）
node tools/dm02-stem-lab/run.mjs /tmp/dm02-sep-9253 --ref 9253889

# 未コミットのローカル編集中のコーデック / リゾルバを分解
node tools/dm02-stem-lab/run.mjs /tmp/dm02-sep-wip \
  --codec /path/to/dm02_body_codec.mjs \
  --resolver /path/to/demon_dm02_resolver.mjs \
  --text "あさひがのぼるよ。" --gain auto

# 事前エンコード済み .dm02 バイナリをそのまま分解（リゾルバをスキップ）
node tools/dm02-stem-lab/run.mjs /tmp/dm02-sep-score --ref 8519dac --dm02 /path/to/score.dm02

# スモークテスト（モック OLA / TD + ローカルにある実コミットを自動検証）
node tools/dm02-stem-lab/test_smoke.mjs
```

> `tool` ブランチ単体や浅いクローンで対象コミットがローカルに無い場合は、先に取得してください:
> ```bash
> git fetch origin 8519daca9ea1b210b6d79d41be56f2f95d1f6e28 bc13917ba7cb61fb16818ff4aa69eeeb9d7bf059 92538892e4d7e332a48365b65de636cae015405d
> ```

## 7ステムの物理対応

| ステム | 物理成分 / 由来 |
|---|---|
| `vt_per` | 純周期声道（声門 LF → 声道 `vt`）。`ef66ced` の 🍎 / 🦍 と同位置 |
| `vt_breath` | 声道内ブレス（`nAsp + nLo + nExh`）＋ 室温フロア |
| `cloud_per` | `makeCloudChain` 内の声門周期成分（`eLF`） |
| `cloud_noi` | `makeCloudChain` 内の 5.3–6.3 kHz 白色雑音幕（`/i/` で `palLift`） |
| `air_noi` | `makeHiAirChain` の 9.0–10.9 kHz エア白色雑音幕 |
| `vfric_rel` | 有声摩擦 `vFricOut`＋リリース破裂パフ `relOut`（`9253889` 以降では声道注入 `relVtInj → vt` もこのステムへ計上） |
| `unv` | Pass 3C の無声子音（自動判定: `8519dac` / `bc13917` は 100 Hz STFT OLA、`9253889` 以降は 48 kHz 連続時間領域フィルタ） |

7 ステムは同一の 20 Hz DC ブロッカを通過した状態で足し合わされ、ピークが `softClipC1` の線形域（`< 0.775`）にある限り原出力と `max|Σ7 − full| < 1e-6` で一致する（`softClipC1` が効く大音量入力では警告を出しつつ `softClipActive: true` を記録）。

## 試聴器で音を変えていないか

- 新しい入力は `--gain auto` で書き出す。固定倍率で最初の16ビット変換時に飽和したデータは、後で下げても元に戻らない。
- HTML は各時刻で正の成分の総和と負の成分の総和を別々に求め、最大絶対値から全128通り共通の倍率上限を決める。打ち消し合っていた成分を単独にしても振り切れず、同じ設定なら全体と単独の音量関係も変わらない。実倍率は画面に表示する。
- Web Audio と HTML から保存する WAV には同じ線形倍率を使う。切り替え時の短いフェード、機器側の音量・再標本化、16ビット丸めは別途考慮する。CLI の `full.wav` は分離前の出力を直接量子化するため、量子化済みの7本の和とは微差がある。
- 以前の HTML では再生時の波形変換と保存時の `tanh` が異なり、倍率を上げると保存時の振幅が 0.9 を境に逆戻りし得た。古い HTML は再生成する。`test_smoke.mjs` はこの境界と128通りの加算を検査する。

## オプション

| オプション | 内容 |
|---|---|
| `--ref <git_ref>` | `neon/dm01/dm02_body_codec.mjs` / `demon_dm02_resolver.mjs` を読む Git 参照（既定: `8519dac`） |
| `--codec <path>` | ローカルの `dm02_body_codec.mjs` を直接読み込み（`--ref` より優先） |
| `--resolver <path>` | ローカルの `demon_dm02_resolver.mjs` を直接読み込み（省略時は `--codec` の同ディレクトリ、なければ `--ref`） |
| `--text <string>` | 合成する日本語文（既定: `ほしのひかり、すこしずつ、ちかづいてきたよ。`） |
| `--dm02 <path>` | 既存の `.dm02` バイナリスコアを直接デコードして分解 |
| `--seed <int>` | PRNG シード（既定: `20260419`） |
| `--gain <num\|auto>` | 出力 WAV・埋込ステムのゲイン（既定: `4.0`。`auto` は全ステム・ミックスのピークがクリップしない倍率を自動算出） |
| `--no-spec` / `--no-html` | PNG / HTML 生成をスキップ（`run.mjs` のみ） |

## 出力ファイル（`<out_dir>`）

- 12 本の 48 kHz 16-bit mono WAV: `full.wav`、`stem_{vt_per,vt_breath,cloud_per,cloud_noi,air_noi,vfric_rel,unv}.wav`、`sep_curtain_vfric.wav`、`sep_all_non_tract.wav`、`minus_curtain_vfric.wav`、`tract_only.wav`
- `stems_payload.json` — 検証誤差・各ステム統計（RMS / >3 kHz / Peak）・音素区間・gzip 埋込データ
- `stem_spectrogram.png` — 5 段同期 0–12 kHz スペクトログラム（24 ms Hann / 2 ms hop / FFT 2048）
- `stem_lab.html` — 外部 CDN 不使用・完全オフラインの 7ch Web Audio ミキサー（再生中切替・ON/OFF/SOLO・試聴倍率切替・区間ジャンプ・WAV 保存）

## 固定 SHA-256 ダイジェスト（`8519dac` 既定実行時に自動検証）

| 対象 | SHA-256 |
|---|---|
| `neon/dm01/dm02_body_codec.mjs` | `89bf0ad4ee9e9cf06d75e560daf50ea961c0786fd6a3fb7515354a44184991ba` |
| `neon/dm01/demon_dm02_resolver.mjs` | `fb17183f2c61d87258062d2b542403bf8d54bbcfd6fc5543a8a0531f95c40e33` |
| `full.wav`（×4 ゲイン） | `b5fe1dd1f590fd19f6e8c826d59591d56f94ea45821d6b84564264292720e8ec` |

生成された WAV・PNG・HTML・JSON はローカルの出力ディレクトリにのみ保存し、Git には絶対にコミットしないこと。
