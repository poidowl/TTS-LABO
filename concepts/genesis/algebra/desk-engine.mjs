// The AKINA compiler owns planning and DM02. Keep the historical desk API.
import { generate } from "../../akina/neon/algebra.mjs";
import { encode8, instrument } from "../../akina/neon/score.mjs";
import sparkless from "../on_air/sparkless.cjs";

export { generate, encode8, instrument };

const clamp = (x, l, h) => Math.min(h, Math.max(l, x));
const even = (x) => (Math.abs(x % 1) === 0.5 ? 2 * Math.round(x / 2) : Math.round(x));
const array = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const lerp = (a, b, t) => a + t * (b - a);
function linear(x, i) {
  const t = clamp(i, 0, x.length - 1),
    a = Math.min(x.length - 2, Math.floor(t));
  return lerp(x[a], x[a + 1], t - a);
}

// Minimum-phase spectrum. Log magnitude is even, so a real cepstrum suffices.
const TAU = 2 * Math.PI;
const SIN = array(256, (k) => Math.sin((TAU * k) / 256)),
  COS = array(256, (k) => Math.cos((TAU * k) / 256));
function phaseResponse(row) {
  let c = new Float64Array(128);
  for (let n = 1; n < 128; n++) {
    let a = row[0] + (n % 2 ? -1 : 1) * row[128];
    for (let k = 1; k < 128; k++) a += 2 * row[k] * COS[(k * n) & 255];
    c[n] = (a * Math.log(10)) / (20 * 128);
  }
  return array(129, (k) => {
    let x = 0;
    for (let n = 1; n < 128; n++) x -= c[n] * SIN[(n * k) & 255];
    return x;
  });
}
const qLevel = (x) => clamp(even(210 + 40 * Math.log10(Math.max(x, 1e-12))), 0, 255);
const edges = array(37, (i) => Math.ceil((400 * 30 ** (i / 36) - 200) / 50));
export function encode132(frames) {
  const code = new Uint8Array(16 + 132 * frames.length);
  const view = new DataView(code.buffer);
  code.set([70, 83, 48, 49]);
  for (const [i, x] of [48000, 480 * frames.length, frames.length].entries())
    view.setUint32(4 + 4 * i, x, true);
  let angle = 0,
    prev = 0;
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    if (!frame) {
      angle = prev = 0;
      continue;
    }
    const { row, hz } = frame;
    if (row.length !== 141 || !row.every(Number.isFinite)) throw Error("Invalid acoustic state");
    if (!(hz >= 70 && hz <= 850)) throw Error("音高が範囲外です");
    if (prev) angle = (angle + 0.005 * (prev + hz)) % 1;
    prev = hz;
    const off = 16 + i * 132,
      phi = phaseResponse(row);
    const envelope = row.slice(0, 129),
      density = (f) => 10 ** (0.1 * linear(envelope, f / 93.75));
    const aper = row.slice(129, 134).map((q) => clamp(q, 0, 1));
    const share = (f) => linear(aper, f / 3000) ** 2;
    const h = array(24, (k) => {
      const freq = (k + 1) * hz;
      return freq >= 12000 ? 0 : density(freq) * hz * (1 - share(freq));
    });
    const noise = array(36, (b) => {
      let power = 0;
      for (let k = edges[b]; k < edges[b + 1]; k++) {
        const f = k * 50;
        power += 50 * density(f) * (f <= 24.5 * hz ? share(f) : 1);
      }
      return power;
    });
    const budget =
      10 ** (0.1 * row[140]) /
      Math.max(
        1e-16,
        h.concat(noise).reduce((a, b) => a + b, 0),
      );
    h.forEach((w, k) => {
      const level = qLevel(Math.sqrt(2 * w * budget));
      if (!level) return;
      const freq = hz * (k + 1),
        idx = off + 4 * k;
      view.setUint16(idx, even(freq * 4), true);
      code[idx + 2] = level;
      code[idx + 3] = even(256 * (angle * (k + 1) + linear(phi, freq / 93.75) / TAU)) & 255;
    });
    noise.forEach((w, b) => (code[off + 96 + b] = qLevel(Math.sqrt(w * budget))));
  }
  return code;
}
export function synthesize(text, model, params = {}) {
  const { frames, events } = generate(text, model, params);
  const code = encode132(frames),
    dm = encode8(frames);
  const audio = sparkless(code, { glottalDepth: 0, plosiveGuard: false, residualScale: 1 });
  return { frames, events, code, dm, audio };
}
