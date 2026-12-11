# voice-metrics-77 — 声の77指標アナライザ

> ラボの基本方針どおり「まず道具をつくり、その道具で声を見る」ための物差し。
> 任意の WAV（＋任意で `.koe`）を **7領域・77指標** で一発測定し、プロファイル（`angel` / `maruko`）の合格帯と照らして **PASS / OUT / INFO / N/A** を出します。
> 数字は「至らん所の候補」を絞るだけ。最後に決めるのは P の耳。

## クイックスタート

```bash
pip install -r tools/voice-metrics-77/requirements.txt      # numpy + scipy のみ

# 基本（エンジェル基準）
python3 tools/voice-metrics-77/analyze.py sample.wav

# 丸子基準＋.koe（領域7）＋JSON/Markdown 書き出し
python3 tools/voice-metrics-77/analyze.py sample.wav --koe sample.koe --profile maruko --json report.json --md report.md

# スモークテスト（音声ファイル不要・合成信号で end-to-end 検証）
python3 tools/voice-metrics-77/test_smoke.py
```

## CLI オプション

| オプション | 説明 |
|---|---|
| `<input.wav>` | 任意の WAV（PCM 8/16/24/32-bit・float32/64・モノ/ステレオ・任意サンプルレート）。内部で 48 kHz モノラルに変換 |
| `--koe <file.koe>` | 対応する `.koe`（KOE1, 52 B/フレーム）。指定時のみ領域7を測定、省略時は N/A |
| `--profile angel\|maruko` | 照合する目標プロファイル（`profiles.json`）。既定 `angel` |
| `--json <out.json>` | 全結果（値・目標・合格帯・gap・判定・補助値）を JSON 出力 |
| `--md <out.md>` | Issue にそのまま貼れる Markdown 表を出力 |
| `--no-node` | 純 JS メータ（`HNR_native`, `inspect_*`）をスキップ（N/A 扱い） |
| `--quiet` | 端末の表を出さない |

- 短いクリップ（約 1.5 s〜）から 30 分級の長尺まで対応。長尺は 60 s チャンクで解析してプールします。
- 有声フレームが 30 未満なら音声系の指標は N/A。`drift_0.5-4Hz_rms_st` は 0.64 s 以上の連続有声区間が必要です。
- `HNR_native` と `inspect_*` は Node.js 18+ で `native_hnr.mjs` を呼びます。`inspect_*` はこのリポジトリの `src/filter1d.mjs`（`--inspect` の Micro 軸）をそのまま使います。10 s を超える入力は 5 s 窓の中央値です。

## 7領域・77指標

| # | 領域 | 数 | 主な指標 |
|---|---|---:|---|
| 1 | 声源 Glottal / Voice Source | 21 | H1−H2, H1*−H2*, H1−A3, H1*−A3*, LF `Rd`/`OQ`/`Ta`, スペクトル傾斜×4, HNR（自己相関・純JS・帯域別×3）, CPP, ジッタ/シマー（母音コア vs 立上り/語尾） |
| 2 | 音程 Pitch / F0 | 9 | F0 中央値・IQR・p10–p90 幅、フレーズ下降率、語尾下げ、50 ms 微揺れ（コア/エッジ）、0.5–4 Hz うねり、F0–音量相関 |
| 3 | 声道・帯域 Vocal Tract / Formants | 17 | F1–F5, B1–B4, 声道長（ΔF法）, 傾斜除去フォルマント山谷差, 母音帯域バランス×5（0.5–1.5 kHz 比）, 子音 5.5–8 kHz |
| 4 | 倍音/ノイズ境界 Harmonic-Noise Crossover | 4 | シルク境界（帯域周期ロックが 0.5 / 0.3 を割る周波数）, 倍音/谷比 2–4 kHz・4–8 kHz |
| 5 | 子音・アタック Consonants / Attacks | 11 | 子音/母音比, s型・sh型摩擦の重心とレベル, 立上り勾配（全帯域/3.5–8 kHz）, アタック時間, `--inspect` リップル密度・曲率 |
| 6 | 時間リズム Temporal Rhythm / Micro-Dynamics | 9 | 音節核レート, 変調スペクトル 0.5–4 / 4–12 / 12–50 Hz, 音節間ディップ, フレーズ立上り/減衰, ダイナミックレンジ, ポーズ床 |
| 7 | `.koe` 空間 | 6 | 縦 SVD 90% モード数, DCT 高次 q14–27, 位相散らばり, フレーム間位相変化, 息 air−voiced（コア/エッジ） |

判定: **PASS** = 合格帯（lo–hi, 両端含む）内 / **OUT** = 帯外（↑高すぎ・↓低すぎと、帯外でどう聞こえやすいかを表示） / **INFO** = 発話内容に強く依存するので判定しない（フォルマント中心周波数など） / **N/A** = 測れない（`.koe` なし、有声不足など）。

## プロファイル（`profiles.json`）

純粋な音響目標値だけを持ちます（`target` = 中心値、`lo`/`hi` = 合格帯）。

- **`angel`（エンジェル）**: 澄んだ人間発話を 5 秒窓ごとに測った分布の中央値と p25–p75。丸く澄んだ癒やしクリア系（全体傾斜 ≈ −10 dB/oct、母音 5.5–8 kHz ≈ −31 dB、シルク境界 ≈ 1.8 kHz、HNR_native ≈ 19.7 dB、3.5–8 kHz 立上り ≈ 10.6 dB/10 ms）。
- **`maruko`（丸子）**: エンジェルの澄み方と耳触り（母音 HNR・シルク境界・子音の丸さ）は死守し、明るさ・音程・テンポだけ明るく可愛い中間に寄せたハイブリッド。36 指標を独自帯（`src: "maruko"`）、残りはエンジェル帯を継承（`src: "angel"`）。
  - 例: 全体傾斜 −6.5〜−5.5 dB/oct、F0 295〜305 Hz、母音 5.5–8 kHz −30〜−26 dB、シルク境界 1.8〜2.8 kHz、HNR_native 18〜22 dB、3.5–8 kHz 立上り ≤ 12 dB/10 ms、変調 0.5–4 Hz 58〜65%。

新しいプロファイルは `profiles.json` の `profiles` に同じ形で足すだけで `--profile <名前>` で使えます。

## 手法メモ

- フレーム: 40 ms Hann / 10 ms hop / 48 kHz。F0 = YIN（16 kHz, 閾値 0.15, 非周期性 < 0.25）＋オクターブ補正。発話区間 = レベル > p95 − 35 dB。
- コア/エッジ: 120 ms 以上の有声区間の先頭・末尾 60 ms をエッジ（立上り/語尾）、内側を母音コア。
- H1/H2/A3: 8192 点スペクトルの倍音ピーク（±15% f0）。`*` は LPC F1–F3/B1–B3 による Iseli–Alwan 補正。
- LF: Fant (1995) の Rd→Ra/Rk/Rg で LF 声門流微分パルスを Rd 0.3–2.7 で数値合成し、実測 H1*−H2*・H1*−A3* を逆引き。OQ = Te/T0, Ta = Ra·T0。
- フォルマント: LPC 12 次・11 kHz・25 ms Hamming・プリエンファシス 0.97（候補 150–5350 Hz, B < 700 Hz）。
- 帯域周期性: 4 次 Butterworth 帯域通過後、T0（±2 サンプル）での正規化相互相関。HNR = 10·log10(r/(1−r))。周期性曲線が一度も閾値を割らない場合、シルク境界は最上位帯 10 kHz を返します。
- ジッタ/シマー: 1.8 kHz ローパス波形の相互相関によるサイクルマーキング（75–800 Hz, 隣接周期比 < 1.3）。
- オンセット: 10 ms RMS / 5 ms hop 包絡のピーク（卓立 ≥ 10 dB）。勾配 = 10 ms あたり最大上昇、アタック時間 = −20 dB → −3 dB。
- `.koe`: 有声 = f0 > 0 かつ発話区間、息 = mean(air12) − mean(voicedErb28)（フレーム毎）。

## ファイル

| ファイル | 役割 |
|---|---|
| `analyze.py` | CLI 入口（表示・判定・JSON/Markdown 出力） |
| `metrics77.py` | 解析コア（WAV 読込・フレーム解析・LF 逆引き・`.koe` 読込・77 指標の集計） |
| `native_hnr.mjs` | 依存ゼロの純 JS メータ（有声 HNR ＋ `--inspect` Micro 軸ブリッジ） |
| `profiles.json` | `angel` / `maruko` の目標値と合格帯 |
| `test_smoke.py` | 合成信号で end-to-end 検証するスモークテスト |
| `requirements.txt` | `numpy`, `scipy` |

要件: Python 3.9+（numpy, scipy）。Node.js 18+ は任意（無ければ `HNR_native` / `inspect_*` が N/A）。音声データ・外部音源は同梱しません。
