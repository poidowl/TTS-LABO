// Offline analysis of a signal, not a physiological source separator.
// The three audio masks partition every complex bin. No oscillator or
// estimated F0 enters this path. Keep edge windows for one-sample tails.
import { fftRadix2 as fft } from "../../koe-script/src/koe_codec.mjs";

const N = 2048, LAST = N / 2, HOP = 480, HALF = 960, RADIUS = 4;
const window = Float64Array.from({ length: 2 * HALF },
  (_, i) => Math.sin(Math.PI * (i + 0.5) / (2 * HALF)));

function spectrum(signal, center) {
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < window.length; i++) {
    const j = center - HALF + i;
    if (j >= 0 && j < signal.length) re[i] = signal[j] * window[i];
  }
  fft(re, im, false);
  const power = new Float64Array(LAST + 1);
  for (let k = 0; k <= LAST; k++) power[k] = re[k] ** 2 + im[k] ** 2;
  return { re, im, power };
}

function add(frame, mask, center, target) {
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let k = 0; k <= LAST; k++) {
    re[k] = frame.re[k] * mask[k];
    im[k] = frame.im[k] * mask[k];
    if (k && k !== LAST) {
      re[N - k] = re[k];
      im[N - k] = -im[k];
    }
  }
  fft(re, im, true);
  for (let i = 0; i < window.length; i++) {
    const j = center - HALF + i;
    if (j >= 0 && j < target.length) target[j] += re[i] * window[i];
  }
}

function median(data) {
  // Insertion sort on small reused neighborhoods.
  for (let i = 1; i < data.length; i++) {
    const x = data[i];
    let j = i;
    while (j && x < data[j - 1]) {
      data[j] = data[j - 1];
      j--;
    }
    data[j] = x;
  }
  return data[data.length >> 1];
}

function salience(near) {
  const t = new Float64Array(near.length);
  const f = new Float64Array(17);
  const row = near[RADIUS].power;
  const ridge = new Float64Array(row.length), attack = ridge.slice(), diffuse = ridge.slice();
  for (let k = 0; k <= LAST; k++) {
    for (let i = 0; i < t.length; i++) t[i] = near[i].power[k];
    for (let i = 0; i < f.length; i++) f[i] = row[Math.max(0, Math.min(LAST, k + i - 8))];
    const alongTime = median(t), acrossFrequency = median(f);
    const sum = alongTime + acrossFrequency;
    const u = sum > 0 ? alongTime / sum : 0.5;
    // If neither direction dominates, assign ambiguity to a third track.
    ridge[k] = Math.max(0, 2 * u - 1);
    attack[k] = Math.max(0, 1 - 2 * u);
    diffuse[k] = 1 - ridge[k] - attack[k];
  }
  return { ridge, attack, diffuse };
}

function check(signal, n = signal?.length) {
  if (!n || signal?.length !== n || !signal.every(Number.isFinite))
    throw Error("Expected equally long, finite, nonempty mono signals");
}

export function splitSource(signal) {
  check(signal);
  const count = signal.length;
  const layers = { ridge: new Float64Array(count), attack: new Float64Array(count),
    diffuse: new Float64Array(count) };
  const near = [];
  const last = Math.floor((count - 1 + HALF) / HOP);
  const frame = i => spectrum(signal, Math.max(-1, Math.min(last, i)) * HOP);
  for (let i = -1 - RADIUS; i < -1 + RADIUS; i++) near.push(frame(i));
  for (let i = -1; i <= last; i++) {
    // Clamp the *context*, not the central synthesis window.
    near.push(frame(i + RADIUS));
    const center = i * HOP;
    const src = near[RADIUS];
    const masks = salience(near);
    for (const key of Object.keys(layers)) add(src, masks[key], center, layers[key]);
    near.shift();
  }
  const rebuilt = new Float64Array(count);
  for (const part of Object.values(layers)) {
    for (let i = 0; i < count; i++) {
      // Four shifts of the squared sine window sum to two at every sample.
      part[i] /= 2;
      rebuilt[i] += part[i];
    }
  }
  return { ...layers, rebuilt };
}

// Apply the same mask to an input recording or an independently synthesized
// FS01 carrier. Guides are two synchronous groups rendered from one DM02
// score. They are used for power only. Do not subtract their waveforms.
// When both guides vanish, bypass. Keep the complementary track for audition.
export function project(carrier, three, four) {
  check(carrier);
  check(three, carrier.length);
  check(four, carrier.length);
  const keep = new Float64Array(carrier.length), other = keep.slice();
  const w = new Float64Array(LAST + 1);
  for (let c = -HOP; c < carrier.length + HALF; c += HOP) {
    const a = spectrum(three, c).power, b = spectrum(four, c).power;
    const source = spectrum(carrier, c);
    for (let k = 0; k <= LAST; k++)
      w[k] = a[k] + b[k] > 0 ? 0.5 * b[k] / (a[k] + b[k]) : 0;
    add(source, w, c, other);
    for (let k = 0; k <= LAST; k++) w[k] = 0.5 - w[k];
    add(source, w, c, keep);
  }
  return { keep, other };
}
