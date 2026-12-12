# Astra Talk MC · 司会の滑舌練習

[研究案内 / Research map](../RESEARCH.md) · [Rust controls and tests](articulation.rs) · [配信実装 / Live implementation](https://github.com/poidowl/Nice_boat_period/blob/1000a9276becec3f356b81d17c169fc79ec3b4f0/mini_bunshinkyoku/src/kuda/talk.rs)

## 音が出るまで / Signal path

1. [KUDA / tokiko Carbon v0.2.4](https://github.com/poidowl/Nice_boat_period/blob/1000a9276becec3f356b81d17c169fc79ec3b4f0/mini_bunshinkyoku/src/kuda/synth.rs#L1736-L1742) が発声スコアとお手本の波形を作る。KUDA supplies a timed score and a synthesized reference waveform.
2. [Astra resolve](https://github.com/poidowl/Nice_boat_period/blob/1000a9276becec3f356b81d17c169fc79ec3b4f0/mini_bunshinkyoku/src/kuda/talk.rs#L581) が両方を使って KOE1 v1 相当のフレームをメモリに組む。Astra uses both inputs to build 52-byte frames at 10 ms intervals. No intermediate file is required.
3. [Astra render](https://github.com/poidowl/Nice_boat_period/blob/1000a9276becec3f356b81d17c169fc79ec3b4f0/mini_bunshinkyoku/src/kuda/talk.rs#L136) がフレームと長さから24 kHzの波形を生成する。The renderer synthesizes the waveform directly from frames and length. [voice](https://github.com/poidowl/Nice_boat_period/blob/1000a9276becec3f356b81d17c169fc79ec3b4f0/mini_bunshinkyoku/src/kuda/talk.rs#L1003) then adjusts level against the reference. KUDA inserts breaths afterwards.
4. [配信条件 / Routing](https://github.com/poidowl/Nice_boat_period/blob/1000a9276becec3f356b81d17c169fc79ec3b4f0/mini_bunshinkyoku/src/main.rs#L1778-L1783) は通常のライブ司会用。The path requires 24 kHz speech with no sung pitch override. If conversion fails, KUDA keeps its original waveform.

今回変えたのは第2段の調音処理。ファイル形式と第3段の波形合成は共通。
All four trials change the resolver. They share the existing frame format and renderer.

## 単独テスト / Standalone checks

```sh
cd concepts/astra/talk-mc
rustc --edition=2021 --test articulation.rs -o /tmp/astra-talk-tests
/tmp/astra-talk-tests
```

配信版から4関数とテストを抽出。列挙型は対象の音だけに絞った。音声生成には上記の配信実装が必要。
This extract checks four control functions with reduced enums. Use the linked engine for audio.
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

「しんぱい・しんたい・しんかい」の「ん」は次の調音位置を先取りする。語末の Uvl は従来の目標値を保つ。
Nasal measurements use a Hann window from 65 to 5 ms before the end of ん and a power-weighted mean over 720–2300 Hz. This centroid differs from the F2 control target.

4回とも発音時刻と長さは一致し、Mac・PC の比較波形は同一。第2回は試聴で判別困難との報告あり。聞き取りやすさの改善は未確定。
Timing and sample counts matched. Mac and PC samples stayed identical. One listener found trial 2 hard to distinguish. These measurements do not establish intelligibility gains or justify dropping cues.

## ハ行 / H and FU

子音の両端で補正量をゼロに戻す。ひ・ひゃ行は3.3 kHz付近を支え、ふは高域を抑える。
The breath_colour function returns a centre in Hz and gain in dB. Apply a Gaussian in frequency with a 750 Hz width for positive gains or 2200 Hz for negative gains, attenuating the adjustment at low signal levels. For FU, measure each Hann-windowed consonant using the sum of squared real FFT magnitudes above 5500 Hz divided by sample count squared, then take 10 log10 and compare medians. Examples include はひふへほ and はな、ひな、ふな.
