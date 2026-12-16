# FS01 residual timing experiment · 残差のタイミングと実効次元

[日本語](#日本語)

**Can a waveform score miss a change in how the parts of a voice fit together?**
In one informal listening session, changing the residual seed kept a whisper convincing.
Removing the residual improved waveform correlation but made the voice sound like it came through a paper tube.
Delaying just the residual produced repeated interruptions. That contrast is reproducible as a signal manipulation.
The listening reports come from one listener, one sentence, fixed order, no blinding.

## Run on your own speech

Use Node.js 20+, Python 3 with NumPy and SciPy, and mono PCM16 WAV at 24 or 48 kHz.
Run from this directory. The script checks the pinned Neon codec's SHA-256 before running it.
Only the codec is downloaded. Audio stays local. The private corpus and audio-derived files are excluded.

```sh
curl -fsSL https://raw.githubusercontent.com/poidowl/TTS-LABO/209d8b6da5681f469f8ff5d8d8e84eb2c01a9e77/neon/fs01/fs01_codec.mjs -o fs01_codec.mjs
python3 timing.py fs01_codec.mjs speech.wav --listen /tmp/five.wav
```

Pass several WAVs to print per-file Pearson correlations and their arithmetic means.
The optional new WAV contains the first input only, in the order below, RMS matched with 400 ms gaps.
Use speech with enough active frames. Undefined correlations appear as nan.

## What changed

We used [Neon V27.2](https://github.com/poidowl/TTS-LABO/commit/209d8b6da5681f469f8ff5d8d8e84eb2c01a9e77) on an existing WAV, skipping the TTS source.
Encode once with perceptualWeight enabled. Keep ten sinusoidal atoms fixed.
The residual is the difference between full and atoms-only decoding of the same FS01 bytes.
The seed controls phases synthesized from the twelve residual band levels.
This experiment leaves the Astra Python codec and FS01 layout unchanged.

| Take | Condition | Wave r | Band r | Dimension r | Listener |
|---|---|---:|---:|---:|---|
| 1 | Reference | 1 | 1 | 1 | reference |
| 2 | Default, seed 108, residual scale 0.72 | .693 | .970 | .978 | full marks |
| 3 | Seed 345 only | .694 | .969 | .989 | full marks |
| 4 | Atoms only | .805 | .936 | .951 | paper tube |
| 5 | Residual delayed 60 ms, circular | .687 | .843 | .577 | intermittent contact |

### Four whispered sentences, mean correlations

| Condition | Wave | Band | Dimension | Shape dimension |
|---|---:|---:|---:|---:|
| Default | .612 | .966 | .967 | .952 |
| Reseed | .615 | .966 | .968 | .969 |
| Atoms only | .756 | .897 | .868 | .914 |
| Circular 60 ms | .613 | .805 | .492 | .569 |
| Zero padded 10 ms | .615 | .943 | .938 | .929 |
| Zero padded 30 ms | .613 | .868 | .710 | .790 |
| Zero padded 60 ms | .613 | .805 | .492 | .569 |

The first four conditions were also measured on four other styles of the same synthetic voice
(four sentences each, 20 clips including whispers). Across those four other styles the mean
dimension correlation ranged from .980 to .985 for default and .820 to .882 for circular delay.
The large effect in whispers was smaller elsewhere. No listening labels were inferred for those clips.

### Definition and limits

- Wave uses all samples. Band uses the median of 24 per-band correlations on active frames.
  Use a 20 ms Hann window every 5 ms and triangular power weights on a log(1 + Hz/229) grid
  with 26 edges from 100 to 11000 Hz. Take square roots. Active means the reference vector norm
  exceeds 3% of its maximum.
- Center each band over 20 successive frames (100 ms nominal, 115 ms total support).
  For the resulting matrix let e be the squared singular values. Participation ratio
  D = sum(e)^2 / sum(e^2) measures how many directions contribute to local variation.
  Dimension r compares D trajectories where frame 11 of 20 is active.
  Shape dimension normalizes each frame to unit norm before centering and requires all 20 frames active.
- D is a proxy for local covariance structure. It does not measure information in bits.
  Its correlation ignores offsets and scale. A scalar D cannot identify which bands moved together.
  The shape control also changes the mask. Circular delay wraps the tail, zero padding discards it.
- Band envelopes also detected the delay. We have no evidence yet that D adds predictive value
  over them or that a given score guarantees perceptual equivalence. The delay mimicked a reported
  symptom. Earlier faults could have other causes. Next compare band-only and band-plus-D predictions
  on held-out speakers with randomized listening order and matched band correlations.

## 日本語

**細部を作り直しても同じ声に聞こえる一方で、成分の時間関係を崩すと別の音が割り込んで聞こえるのか。**
この問いを、同じFS01の10本の振動を固定して調べた。上のコマンドで手元の音声から5連の試聴用WAVと測定値を作れる。
音源や個別の声データは公開しない。元の標本での再集計には手元の素材が必要。

（1）原音、（2）通常復元、（3）残差の位相を作る乱数だけ変更、（4）残差なし、（5）残差だけ60 ms循環遅延。
ささやき1文での一人の感想は（2）（3）が満点、（4）が紙筒越し、（5）がプラグをいじったような断続感。
（4）では波形相関が上がった。（5）では通常復元と波形相関が近いまま、実効次元の推移の相関が0.978から0.577へ落ちた。

実効次元は24帯域の振幅が局所的に何方向に動くかを参加率で表したもの。上の第1表は試聴した1文、第2表はささやき4文の平均。
遅延の冒頭を無音で埋めても傾向は残った。帯域ごとの振幅包絡も遅延を捉えた。
紙筒の例では次元の相関も0.951と高い。合否の閾値には使えない。
次は帯域包絡の一致度を揃え、実効次元を加えると未使用の話者で聴感の予測が改善するかを調べる。
