# Astra Talk MC · 司会の滑舌練習

[研究案内 / Research map](../RESEARCH.md) · [Rust controls and tests](articulation.rs) · [配信実装 / Live implementation](https://github.com/poidowl/Nice_boat_period/blob/5eaaa81d8d2ff92705a1e3cdc4ae49e99ed6b812/mini_bunshinkyoku/src/kuda/talk.rs)

## 音が出るまで / Signal path

1. [KUDA / tokiko Carbon v0.2.4](https://github.com/poidowl/Nice_boat_period/blob/5eaaa81d8d2ff92705a1e3cdc4ae49e99ed6b812/mini_bunshinkyoku/src/kuda/synth.rs#L1736-L1742) が発声スコアとお手本の波形を作る。KUDA supplies a timed score and a synthesized reference waveform.
2. [Astra resolve](https://github.com/poidowl/Nice_boat_period/blob/5eaaa81d8d2ff92705a1e3cdc4ae49e99ed6b812/mini_bunshinkyoku/src/kuda/talk.rs#L624) が両方を使って KOE1 v1 相当のフレームをメモリに組む。Astra uses both inputs to build 52-byte frames at 10 ms intervals. No intermediate file is required.
3. [Astra render](https://github.com/poidowl/Nice_boat_period/blob/5eaaa81d8d2ff92705a1e3cdc4ae49e99ed6b812/mini_bunshinkyoku/src/kuda/talk.rs#L136) がフレームと長さから24 kHzの波形を生成する。The renderer synthesizes the waveform directly from frames and length. [voice](https://github.com/poidowl/Nice_boat_period/blob/5eaaa81d8d2ff92705a1e3cdc4ae49e99ed6b812/mini_bunshinkyoku/src/kuda/talk.rs#L1059) then adjusts level against the reference. KUDA inserts breaths afterwards.
4. [配信条件 / Routing](https://github.com/poidowl/Nice_boat_period/blob/5eaaa81d8d2ff92705a1e3cdc4ae49e99ed6b812/mini_bunshinkyoku/src/main.rs#L1778-L1783) は通常のライブ司会用。The path requires 24 kHz speech with no sung pitch override. If conversion fails, KUDA keeps its original waveform.

今回変えたのは第2段の調音処理。ファイル形式と第3段の波形合成は共通。
All five trials change the resolver. They share the existing frame format and renderer.

## 単独テスト / Standalone checks

```sh
cd concepts/astra/talk-mc
rustc --edition=2021 --test articulation.rs -o /tmp/astra-talk-tests
/tmp/astra-talk-tests
```

配信版から4関数と発声動作とテストを抽出。列挙型は対象の音だけに絞った。音声生成には上記の配信実装が必要。
This extract checks four control functions and a gesture planner with reduced enums. Use the linked engine for audio.
For articulation, dt is relative to the consonant end. The tuple gives F2 in Hz, noise gain in dB and voiced gain in dB. Sibilant phase spans the consonant. Nasal phase spans the whole mora.

## 観測 / Observations

各回は直前版との比較。例示設定で「ぬくみ」に talk_mc を明示指定したローカル合成。配信録音の測定ではない。
Each trial compares adjacent builds using the example voice bank with talk_mc enabled for ぬくみ. Logs and medians come from local synthesis.

|変更 / Change|例文数 / Lines|観測 / Measurement|
|---|---:|---|
|[閉鎖・開放、マ・ナ・ラ / Stops, nasals and tap](https://github.com/poidowl/Nice_boat_period/commit/e889ef6c7d1312a8ecdfe53d264adc2d1325170f)|12|K (n=8), final 32 ms level relative to first half, median +2.4 → +5.3 dB|
|[摩擦・破擦 / Fricatives and affricates](https://github.com/poidowl/Nice_boat_period/commit/4999e65410be68f8be753a1bd1b03b7ef70e5bd7)|18|Final 25 ms relative to first third, median CH (n=9) +6.3 → +10.2 dB, TS (n=8) +7.7 → +11.3 dB|
|[撥音 / Moraic nasal](https://github.com/poidowl/Nice_boat_period/commit/abcf1d9198f38491a206764dc120b02328803569)|28|Median spectral centroid before labials (n=9) 1145 → 976 Hz, before alveolars (n=8) 1117 → 1379 Hz|
|[ハ行 / Breath colour](https://github.com/poidowl/Nice_boat_period/commit/1000a9276becec3f356b81d17c169fc79ec3b4f0)|38|FU (n=8), median high-band energy above 5.5 kHz decreased by 1.9 dB|
|[発声動作 / Z, J, Y, W](https://github.com/poidowl/Nice_boat_period/commit/5eaaa81d8d2ff92705a1e3cdc4ae49e99ed6b812)|50|Median low/high ratio Z (15) −13.9 → −10.9 dB, J (13) −11.2 → −9.1 dB|

「しんぱい・しんたい・しんかい」の「ん」は次の調音位置を先取りする。語末の Uvl は従来の目標値を保つ。
Nasal measurements use a Hann window from 65 to 5 ms before the end of ん and a power-weighted mean over 720–2300 Hz. This centroid differs from the F2 control target.

5回とも発音時刻と長さは一致し、Mac・PC の比較波形は同一。第2回は試聴で判別困難との報告あり。聞き取りやすさの改善は未確定。
Timing and sample counts matched. Mac and PC samples stayed identical. One listener found trial 2 hard to distinguish. These measurements do not establish intelligibility gains or justify dropping cues.

## ハ行 / H and FU

子音の両端で補正量をゼロに戻す。ひ・ひゃ行は3.3 kHz付近を支え、ふは高域を抑える。
The breath_colour function returns a centre in Hz and gain in dB. Apply a Gaussian in frequency with a 750 Hz width for positive gains or 2200 Hz for negative gains, attenuating the adjustment at low signal levels. For FU, measure each Hann-windowed consonant using the sum of squared real FFT magnitudes above 5500 Hz divided by sample count squared, then take 10 log10 and compare medians. Examples include はひふへほ and はな、ひな、ふな.

## 発声動作から初代 .koe へ / Gesture to KOE1 v1

時間を持たない動作をモーラごとに決め、子音を位相0〜1、母音を1〜2に割り当てる。ヤ・ワは位相0.58から1.30で母音へ移動する。ザ・ジは周期音と摩擦の配分を変える。Carbonのスコアとお手本波形は引き続き必要。A005のファイル変換は未検証。

Plan once per eligible mora, then sample the gesture at the centre of each 10 ms frame. Phase 0–1 spans the consonant and 1–2 the vowel. Glide moves the formant targets across the boundary. Buzz balances voiced energy and friction, with stronger attenuation at phrase start. For Z/J measure 10 log10 of energy below 1.5 kHz divided by energy above 3.5 kHz in each Hann-windowed consonant. The score and guide remain necessary. This experiment does not read A005 files.

### 別レンダラでの確認 / Cross-render check

In a local test build only, export the rows just after resolve in voice. Use the example ぬくみ bank with talk_mc enabled and rate set to Some(0.85), Some(1.0) or Some(1.15). Input text was 「ざせき、じかん、やま、わたし。」 without quotes. The following snippet writes one test utterance per run in a scratch directory.

```rust
let mut data = b"KOE1".to_vec();
data.extend(1u16.to_le_bytes());
data.extend(24000u32.to_le_bytes());
data.extend((x.len() as u32).to_le_bytes());
data.extend(240u16.to_le_bytes());
for row in &rows { data.extend(row); }
std::fs::write("gesture.koe", data).unwrap();
```

Run `python3 concepts/astra/astra.py gesture.koe gesture.wav` from the LABO root with the file there. The [Python decoder](../astra.py) returned 72,480 / 78,840 / 85,320 samples respectively at 24 kHz, matching the Rust output lengths. This checks format compatibility and duration only. The two renderers can produce different waveforms. The on-air build writes no test files.
