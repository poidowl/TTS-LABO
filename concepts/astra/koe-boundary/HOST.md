# A voice you can replay from a score / 譜だけから鳴る声

An offline experiment for the Astra branch. Run at the root with Node 22+.
The two commands run in separate processes. Use a fresh filename for each run.

```sh
d=concepts/astra/koe-boundary
node "$d/host-cli.mjs" write 'あした、すきなけしきをみにいこう。' demo.koe 2
node "$d/host-cli.mjs" read demo.koe demo.wav
node --test "$d"/*.test.mjs
```

The writer uses the existing [KUDA](../../../src/engines/kuda.mjs) waveguide
and its 5 ms pitch/voicing plan. The waveform is temporary. The 24 kHz,
10 ms KOE1 file contains the regular 52-byte rows. The separate reader uses
the unmodified default synthesis of the bundled KOE1 decoder at this rate.
It works without the pitch plan, text, room response, recording, neural
weights, original waveform, per-cycle data or hidden side channel. A peak
limit applies only on 16-bit WAV export. Preparation of an utterance is
offline. Default voice routes elsewhere are untouched.

The last argument selects an optional source intervention. 1 is unchanged,
0 and 2 apply opposite changes to a pulse model, using [the same spectral
and phase transformation](SOURCE.md). They keep the written clock and
aperiodic fields. This assumes a source family for the purpose of editing.
A correct transformation for a real speaker is not established.

## Two analysis interventions

* `encodeWavToKoe(x, sr, {pitchGuide})` accepts one number per row.
  0 means unvoiced, 68…min(650, sr/8) is the pitch estimate in Hz. The
  adjacent-period refinement and weak-period rejection still run.
  An exactly silent row overrides a positive guide. The estimate may
  differ from the written F0. Omit the guide for ordinary pitch tracking.
* `cycleWindow:'hann4'` folds a four-cycle Hann-weighted neighborhood into
  a periodic estimate. It trades temporal detail for smoother spectral
  estimation. It changes the periodic analysis only. A single passing
  burst may leak into a larger neighborhood and strong pitch slides can
  still smear harmonics. The default `'pair'` uses the usual two adjacent
  cycles. For the previous unassisted analysis use
  `writeHost(text,{guide:false,cycleWindow:'pair'})`.

### An independent alignment experiment

`alignArticulation(base,guide,[[t0,u0],[t1,u1],...],{shape:true,air:true})`
works on two generated KOE1 scores with matching pronunciation. Supply
strictly increasing pairs of landmark times in seconds, e.g. the closures,
vowel starts and ends for corresponding moras. It is up to the caller to
identify corresponding sounds. Outside the mapped interval the bytes do
not change. A monotone piecewise linear clock samples the guide.
The 28 levels move as a relative shape, preserving estimated power on
the recipient's harmonic grid before quantization. Support fades beyond
one frame from guide voicing and stops at four. The 12 air values are
sampled separately. Pitch, voicing, residual angles, attack and shimmer
bytes are retained. Total phase changes when the envelope changes.
This is a probe of articulation, not an identity-preserving transfer.
Forcing unrelated phonemes to match can destroy intelligibility.

## 日本語

かなを管の合成器で一度発音し、発音予定を手掛かりに分析する。
音高の予定を渡すことと、4周期に重みを付けて倍音を測ることは独立に切り替えられる。
一度書いた譜の再生に、かなや元波形は要らない。末尾の数字は1が無加工、
0と2は仮定した発振の型を変える。音声認識の結果から好みや可憐さは判定できない。

別の試作 `align.mjs` では、同じ発音をする二つの譜に対してモーラの対応時刻を
渡せる。受け手の音程と時刻は維持。響きの形と息を片方ずつ移せる。
対応時刻の推定は含まない。声質だけの交換を保証する機能ではない。
