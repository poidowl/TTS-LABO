// One uninterrupted vowel. Move the magnitude vectors of the two scores
// along an arc, then re-encode phase offsets against the quantized envelope.
// No PCM enters the interpolation. Source rows have already been leveled.
import { read, minimumPhase, wrap, at, clamp } from "./play.mjs";
import { HEADER_BYTES as B, FRAME_BYTES as F, VOICED_HZ_GRID as V } from "../../koe/src/koe_codec.mjs";
const tau = 2 * Math.PI;
const amp = (x) => (x <= -95 ? 0 : 10 ** (x / 20));
const q = (x) => (x <= 0 ? 0 : clamp(Math.round(190 + 40 * Math.log10(x)), 0, 255));
const lerp = (a, b, t) => a + t * (b - a);
const sCurve = (t) => t * t * (3 - 2 * t);
const angle = (a, b, t) => a + t * wrap(b - a);

function energy(v, f) {
  let h = 0;
  for (let i = 1; i * f < 10800 && i <= 64; i++) h += amp(at(V, v, i * f)) ** 2;
  return Math.sqrt(h);
}
// Interpolate the row components with a single clock. Interpolating residual
// phase alone would introduce motion from the changing minimum-phase filter.
function rowAt(score, atRow) {
  const i = Math.floor(atRow),
    u = atRow - i;
  const a = score.frames[i],
    b = score.frames[Math.ceil(atRow)];
  const p = minimumPhase(a, score.sr),
    q = minimumPhase(b, score.sr);
  const v = a.voicedDb.map((x, k) => lerp(x, b.voicedDb[k], u));
  return {
    f: a.f0,
    amp: v.map(amp),
    rms: energy(v, a.f0),
    air: a.airBinDb.map((x, k) => lerp(amp(x), amp(b.airBinDb[k]), u)),
    phase: a.lowPhase.map((x, k) => angle(x + p[k], b.lowPhase[k] + q[k], u)),
    shimmer: lerp(a.shimmer, b.shimmer, u),
    attack: lerp(a.attackTilt, b.attackTilt, u),
  };
}
export function bend({ bytes, log }) {
  const score = read(bytes),
    [a, b] = log;
  if (a.len !== b.len || a.len < 25) throw Error("Two matched held notes required");
  const freq = score.frames[a.start].f0;
  if (
    freq < 60 ||
    [a, b].some((c) => score.frames.slice(c.start, c.start + c.len).some((r) => r.f0 !== freq))
  )
    throw Error("Expected identical pitch");
  const n = 320,
    lead = 12,
    rows = 350;
  const z = new Uint8Array(B + F * rows);
  z.set(bytes.subarray(0, B));
  const dv = new DataView(z.buffer);
  dv.setUint32(10, rows * score.hop, true);
  for (let k = B; k < z.length; k += F) {
    z[k + 2] = 128;
    z.fill(128, k + 32, k + 40);
  }
  for (let i = 0; i < n; i++) {
    const k = B + (lead + i) * F;
    // Hold each identity at the ends and around the midpoint.
    const t = sCurve(clamp((Math.min(i, n - 1 - i) - 42) / 96, 0, 1));
    const pos = i < 7 ? i : i >= n - 7 ? a.len + i - n : 7 + ((a.len - 15) * (i - 7)) / (n - 15);
    const x = rowAt(score, a.start + pos),
      y = rowAt(score, b.start + pos);
    const l = Math.cos((Math.PI / 2) * t),
      r = Math.sin((Math.PI / 2) * t);
    const sum = x.amp.map((v, j) => l * v + r * y.amp[j]);
    const fit = energy(
      sum.map((v) => (v > 0 ? 20 * Math.log10(v) : -95)),
      freq,
    );
    const g = lerp(x.rms, y.rms, t) / Math.max(fit, 1e-12);
    dv.setUint16(k, freq * 32, true);
    z[k + 2] = Math.round(255 * lerp(x.attack, y.attack, t));
    z[k + 3] = Math.round(255 * lerp(x.shimmer, y.shimmer, t));
    for (let j = 0; j < 28; j++) z[k + 4 + j] = q(sum[j] * g);
    for (let j = 0; j < 12; j++) z[k + 40 + j] = q(Math.hypot(l * x.air[j], r * y.air[j]));
    const voicedDb = Float64Array.from(z.subarray(k + 4, k + 32), (v) => v / 2 - 95);
    const mp = minimumPhase({ f0: freq, voicedDb }, score.sr);
    for (let h = 0; h < 8; h++)
      z[k + 32 + h] =
        Math.round((wrap(angle(x.phase[h], y.phase[h], t) - mp[h]) / tau + 0.5) * 256) & 255;
  }
  return z;
}
