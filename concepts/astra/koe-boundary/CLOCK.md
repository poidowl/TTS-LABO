# One slider, two timelines / 残す量を一つのつまみで変える

Build an offline page from the Astra checkout. Node 22+, no installation.

~~~sh
d=concepts/astra/koe-boundary
node "$d/desk.mjs" koe-lab.html
node --test "$d"/*.test.mjs
~~~

Open the generated `koe-lab.html` in a browser. The source template in this
directory needs the build step. Enter kana or load an exact 24 kHz KOE1 v1 file
(up to one minute, 5–20 ms per row). Press play. Toggle the original during
playback or save the edited score and WAV locally. The page does not send
audio or votes anywhere. A short crossfade applies when switching. For WAV
and preview, each entire take is attenuated only if its peak would exceed 0.65.

## What is saved?

Only expanded **KOE1** and WAV are offered for export. Two in-memory experiments
measure actual space use, including timing, metadata and unused space. They are
not new public audio formats. The original, kana, intermediate sound, and any
selection history are unavailable to expansion. These are offline probes that
can use later frames. Within a voiced stream, two adjacent selected knots can
straddle a pause or cross a word boundary.

* The budget is 20 + 52 × round(n × setting / 136) bytes, rounded up to at
  least three rows and capped at n. At n rows the desk uses the exact original
  (16 + 52n). The plotted heights are maxima of the two kinds of band code,
  and the small marks are saved time points. Neither is a perceptual score.
* [Whole rows](knots.mjs) cost 52 bytes on a uniform grid, 54 including an
  absolute row number on an adaptive grid. Uniform interpolation, nearest
  neighbor and greedy splitting at the largest deviation are shown. Arc
  length and a conditional safeguard for voicing boundaries are also available
  to experiments. For 136 rows at setting 20 this buys 20 uniform or 19
  adaptive rows. Merely keeping voicing boundaries can exhaust the budget.
* [Separate streams](streams.mjs) cost two bits per original row before any
  retained values. One bit marks nonzero F0. One marks any nonzero air code.
  On each respective active grid, retain evenly spaced points. Each voiced
  point costs 24 + 37b bits, each air point 8 + 13b. This covers pitch, a
  maximum code per spectrum, normalized shape in **code space**, phase,
  shimmer and attack. At settings 20 and 60, b is 4 and 6. Other settings use
  a stepwise rule, so larger budgets need not be perceptually better.
  Interpolate rounded shape and maximum separately. Wrap phases on their
  short arc. Inactive fields are zeroed. **Even 8-bit** packing can change a
  file that carries information in inactive fields. For an exact backup, use
  the original.
* A strong control for storage is lossless compression. Delta-code adjacent
  rows modulo 256, transpose into 52 lanes, then compress with XZ. Charge
  20 bytes plus the entire compressed stream. If it fits, every row survives.

## Reproducible operation

~~~js
import {writeHost,readHost} from './host.mjs';
import {packStreams,expandStreams} from './streams.mjs';
import {packExperiment,expandExperiment} from './knots.mjs';

const original=writeHost('あした、すきなけしきをみにいこう。',{source:2});
const n=(original.length-16)/52;
const B=20+52*Math.round(n*20/136);
const a=expandExperiment(packExperiment(original,B,{strategy:'uniform'}));
const b=expandStreams(packStreams(original,B,{bits:4}));
console.log(B, a.indices.length, b.indices.map(v=>v.length));
const compare=[original,a.bytes,b.bytes].map(readHost);
~~~

## 日本語

「等間隔」は残した行を直線で結ぶ。「変化を追う」は直線から外れる時点を
優先する。「声と息を分ける」は両者の時点を別々に数える。周期成分のある
行と、息・摩擦の欄に値がある行の重なりも残る。たとえば136行に対して
20行分という設定なら、どれも実験上は1,060バイト。保存する譜は通常の
レンダラで読めるよう全行に展開する。再生時間は変えない。

同じ容量でも捨てている情報は違う。信号の距離、認識器の読み違い、聴く人が
声の違いに気づくかどうかは、別々に記録する。
