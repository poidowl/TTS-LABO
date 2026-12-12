# Astra Resolver 01 · かなから KOE1 へ

[Source map / 材料帳](LINEAGE.md) · [Measurements / 実測](study.json) · [Source pins / 出典](sources.tsv)

**Can two good consonant rules make a bad pair?** 草薙は「タ」に短い破裂をすでに書く。引越の規則でさらに一発足すとどうなるか。元の一発ぶんを配り直すとどうなるか。同じ読みと同じレンダラで試せる。

This research resolver emits editable KOE1 directly from a short Japanese reading. It uses the lab's JavaScript modules with no recorded guide, learned weights, external packages or network access. The production stream is untouched.

## Listen / 聴く

From this directory, with Node.js 18+ and fresh output paths, run the following commands.

~~~sh
node run.mjs overlay
node run.mjs moved 'あした、すきなけしきをみにいこう。' '{"routing":"move"}'
node run.mjs pitch 'ねもたん' '{"pitch":[0,4,0,0]}'
node --test test.mjs
~~~

Compare **overlay/classic.wav** and **moved/classic.wav** first. Listen for the release of タ at about 0.37 s and whether キ stays distinct. Each folder holds voice.koe, trace.json, classic.wav and ring.wav. The latter uses Carbon and has a 60 ms tail. Playback gain targets RMS 0.065 with a peak ceiling of 0.88. Optional Python playback uses the dependencies in [requirements.txt](../requirements.txt) and separate gain handling.

~~~sh
python3 ../astra.py moved/voice.koe moved/astra.wav
~~~

まず classic 同士で「した」を比べる。次に同じ譜面を ring で鳴らすと、レンダラだけを交換できる。音量は各ファイルで調整している。trace の時刻はレンダラに入る前の指示で、音のピークとはずれることがある。

## Reuse / 組み込み

~~~js
import { resolveKanaKoe, renderKoeCarbon } from './src/index.mjs'; // from the lab root
const { bytes, trace } = resolveKanaKoe('あした', { routing: 'move' });
const { pcm, sr } = renderKoeCarbon(bytes);
~~~

- **Reading** — supply kana, up to 400 UTF-16 units. A small Haruko lexicon handles some kanji. Unknown kanji raise an error. Tsukinami's particle, long-vowel and devoicing heuristics still apply. Inspect trace.moras.
- **Pitch** — hz sets register (90–440, default 281). pitch supplies one offset in semitones (±8) per non-pause mora including ッ. Silent moras stay silent. rate scales durations (0.75–1.5, default 1.08).
- **Ablations** — tract, jet, onset and breath range from 0 to 1. Defaults are 0.6, 1, 1 and 1. jet controls both friction edges and releases. A zero setting retains the original consonant bands.
- **Routing** — overlay is the initial additive baseline. move replaces the existing /p t k/ burst with a four-slot distribution using the same scalar budget. single uses a closure-dependent phase-distance kernel for the same allocation. Neither mode guarantees equal acoustic energy after spectral shaping, quantization and playback.
- **Format** — 5 ms controls feed a 24 kHz KOE1 score, 16-byte header and 52 bytes per 10 ms frame. The last frame can be partial. Low harmonic phase offsets are neutral and voiced shimmer is fixed. The tube model and breath load are approximations. Long unpunctuated speech can exhaust the budget without inserting a breath.

## Experiment / 検証

~~~sh
node study.mjs > repeat.json
node compare.mjs voices
~~~

[study.mjs](study.mjs) renders eight short readings with eight resolver settings and one extra Carbon pass per reading. The table uses the classic renderer. Link is the mean of the eight rounded cross-band difference cosines. MIMI counts SOLO events. Mirror flags count observed triggers across the lab's 15 proposed diagnostic axes. No listener preference is inferred.

| Setting | Mean Link | MIMI events | Mirror flags | First タ over threshold |
|---|---:|---:|---:|---:|
| noJet | 0.651 | 8 | 26 | 4.15 dB |
| full (overlay) | 0.717 | 8 | 26 | 2.80 dB |
| move | 0.751 | 8 | 27 | 1.46 dB |
| single | 0.743 | 8 | 27 | 2.70 dB |

On the first line the direct score has 259 frames, 13,484 bytes and 62,040 samples. With move, the first タ peak shifts from 365 to 375 ms. Link rises on six readings and ties on two versus overlay. The extra flag is F90 on 「あしたのちゃいろいそら。」. A flag is a prompt to inspect the signal. It cannot establish the perceptual cause. The test set guided development and is too small to support a general quality claim.

「タ」の突出は小さくなったが、警報は残った。配分を凝った single が move に勝つとも限らない。F90 は低域を再点検する手掛かり。人間の聞き取りと好みは未判定。実験の初期条件を既定値に残した。

[compare.mjs](compare.mjs) also runs KUDA, Hitofude, Hikkoshi, Haruko and Chimera with their own defaults. For each it saves native PCM as WAV, derives KOE1 from that PCM at the native rate, then renders classic WAV. probes.json includes F0 percentiles (10, 50, 90 among voiced frames), sample counts and audits. Direct paths skip waveform analysis entirely. The five controls differ in voice, timing, pitch and sample rate. Compare each with its own round trip. Their raw counts cannot rank the engines.

## Optional reference collection / 参考実装の取り寄せ

~~~sh
python3 collect.py /tmp/tts-reference --repo hikkoshiTTS
python3 collect.py /tmp/tts-all
python3 collect.py /tmp/tts-offline --local /path/to/bare-mirrors
~~~

Use Python 3.9+ and choose one command. Each needs a fresh directory outside the checkout. The first two access public GitHub. The last reads local bare repositories with the names in [sources.tsv](sources.tsv). All modes verify the source blobs and MIT notices before writing them. On failure discard the partial directory. The resolver has no dependency on this archive.
