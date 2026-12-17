/**
 * concepts/cinderella/ear/fs01_mini.mjs — Self-Contained 48 kHz FS01 Codec for Core & Cinderella Experiments
 *
 * Matches the 16-byte header + 52-byte / 10 ms row layout (10 free sinusoids + 12 residual bands).
 * Zero external dependencies, zero audio files stored.
 */

const SR_48K = 48000;
const HOP_10MS = 480;
const WIN_20MS = 960;
const FFT_N = 2048;
const ATOM_COUNT = 10;
const RESID_BANDS = 12;
const ROW_BYTES = 52;
const HEADER_BYTES = 16;

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

export function fftRadix2(re, im, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (sign * 2 * Math.PI) / len;
    const wRe = Math.cos(ang), wIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let curRe = 1.0, curIm = 0.0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j], uIm = im[i + j];
        const vRe = re[i + j + half] * curRe - im[i + j + half] * curIm;
        const vIm = re[i + j + half] * curIm + im[i + j + half] * curRe;
        re[i + j] = uRe + vRe; im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe; im[i + j + half] = uIm - vIm;
        const nxtRe = curRe * wRe - curIm * wIm;
        curIm = curRe * wIm + curIm * wRe;
        curRe = nxtRe;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }
}

const HANN_960 = Float64Array.from({ length: WIN_20MS }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WIN_20MS));
const SQRT_HANN_960 = Float64Array.from(HANN_960, (v) => Math.sqrt(v));
const HANN_960_ENERGY = HANN_960.reduce((a, b) => a + b * b, 0);
const T_VEC = Float64Array.from({ length: WIN_20MS }, (_, i) => (i - HOP_10MS) / SR_48K);
const FS01_EDGES = Float64Array.from({ length: RESID_BANDS + 1 }, (_, i) => 400.0 * Math.pow(30.0, i / 12.0) - 200.0);

function packLevel(a) {
  return clamp(Math.round(40.0 * Math.log10(Math.max(1e-8, a)) + 210.0), 0, 255);
}

function unpackLevel(q) {
  return q === 0 ? 0.0 : Math.pow(10.0, (q - 210.0) / 40.0);
}

function synthToneInto(dst, freqQHz, magCode, phaseCode) {
  if (magCode === 0) return;
  const amp = unpackLevel(magCode);
  const fHz = freqQHz * 0.25;
  const ph0 = phaseCode / 256.0;
  for (let i = 0; i < WIN_20MS; i++) dst[i] += amp * Math.cos(2.0 * Math.PI * (fHz * T_VEC[i] + ph0));
}

function makeMulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296.0;
  };
}

export function encodeFs01(samples48k) {
  const len = samples48k.length;
  const nRows = Math.ceil(len / HOP_10MS);
  const padLeft = HOP_10MS >> 1;
  const pad = new Float64Array(padLeft + len + HOP_10MS * 2);
  for (let i = 0; i < len; i++) pad[padLeft + i] = samples48k[i];

  const out = new Uint8Array(HEADER_BYTES + nRows * ROW_BYTES);
  const dv = new DataView(out.buffer);
  out[0] = 0x46; out[1] = 0x53; out[2] = 0x30; out[3] = 0x31;
  dv.setUint32(4, SR_48K, true);
  dv.setUint32(8, len, true);
  dv.setUint32(12, nRows, true);

  const z = new Float64Array(WIN_20MS);
  const re = new Float64Array(FFT_N), im = new Float64Array(FFT_N);
  const mag = new Float64Array((FFT_N >> 1) + 1);
  const toneBuf = new Float64Array(WIN_20MS);
  const RES_FFT = 1024;
  const rRe = new Float64Array(RES_FFT), rIm = new Float64Array(RES_FFT);

  for (let row = 0; row < nRows; row++) {
    const base = row * HOP_10MS;
    for (let i = 0; i < WIN_20MS; i++) z[i] = pad[base + i];
    const rowOff = HEADER_BYTES + row * ROW_BYTES;

    for (let kAtom = 0; kAtom < ATOM_COUNT; kAtom++) {
      re.fill(0); im.fill(0);
      for (let i = 0; i < WIN_20MS; i++) re[i] = z[i] * HANN_960[i];
      fftRadix2(re, im, false);

      let bestBin = 3, bestVal = -1.0;
      for (let b = 3; b <= 400; b++) {
        const m = Math.hypot(re[b], im[b]);
        mag[b] = m;
        if (b < 400 && m > bestVal) { bestVal = m; bestBin = b; }
      }
      mag[2] = Math.hypot(re[2], im[2]);
      const a = Math.log(mag[bestBin - 1] + 1e-15);
      const b = Math.log(mag[bestBin] + 1e-15);
      const c = Math.log(mag[bestBin + 1] + 1e-15);
      const u = clamp((a - c) / (2.0 * (a - 2.0 * b + c) + 1e-20), -0.5, 0.5);
      const freqQHz = clamp(Math.round((4.0 * (bestBin + u) * SR_48K) / FFT_N), 0, 65535);
      const fHz = freqQHz * 0.25;

      let phRe = 0.0, phIm = 0.0;
      for (let i = 0; i < WIN_20MS; i++) {
        const zw = z[i] * HANN_960[i];
        const ang = -2.0 * Math.PI * fHz * T_VEC[i];
        phRe += zw * Math.cos(ang);
        phIm += zw * Math.sin(ang);
      }
      phRe = (2.0 * phRe) / HOP_10MS;
      phIm = (2.0 * phIm) / HOP_10MS;
      const amp = Math.hypot(phRe, phIm);

      let outFreq = 0, outMag = 0, outPhase = 0;
      if (amp > 6e-6) {
        outFreq = freqQHz;
        outMag = packLevel(amp);
        outPhase = ((Math.round((Math.atan2(phIm, phRe) * 128.0) / Math.PI) % 256) + 256) % 256;
      }
      const atomOff = rowOff + kAtom * 4;
      dv.setUint16(atomOff, outFreq, true);
      out[atomOff + 2] = outMag;
      out[atomOff + 3] = outPhase;

      if (outMag > 0) {
        toneBuf.fill(0);
        synthToneInto(toneBuf, outFreq, outMag, outPhase);
        for (let i = 0; i < WIN_20MS; i++) z[i] -= toneBuf[i];
      }
    }

    rRe.fill(0); rIm.fill(0);
    for (let i = 0; i < WIN_20MS; i++) rRe[i] = z[i] * HANN_960[i];
    fftRadix2(rRe, rIm, false);
    const normScale = 2.0 / (RES_FFT * HANN_960_ENERGY);
    const binHz = SR_48K / RES_FFT;
    for (let g = 0; g < RESID_BANDS; g++) {
      const lo = FS01_EDGES[g], hi = FS01_EDGES[g + 1];
      let pSum = 0.0;
      const bStart = Math.max(1, Math.ceil(lo / binHz));
      const bEnd = Math.min(RES_FFT >> 1, Math.ceil(hi / binHz));
      for (let b = bStart; b < bEnd; b++) {
        const f = b * binHz;
        if (f >= lo && f < hi) pSum += (rRe[b] * rRe[b] + rIm[b] * rIm[b]) * normScale;
      }
      out[rowOff + 40 + g] = packLevel(Math.sqrt(pSum));
    }
  }
  return out;
}

export function decodeFs01(buf, { seed = 108, residualScale = 1.0 } = {}) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const length = dv.getUint32(8, true);
  const nRows = dv.getUint32(12, true);
  const RES_FFT = 1024;
  const binHz = SR_48K / RES_FFT;
  const y = new Float64Array(nRows * HOP_10MS + WIN_20MS);
  const norm = new Float64Array(y.length);
  const v = new Float64Array(WIN_20MS);
  const rRe = new Float64Array(RES_FFT), rIm = new Float64Array(RES_FFT);
  const rng = makeMulberry32(seed);

  for (let row = 0; row < nRows; row++) {
    const rowOff = HEADER_BYTES + row * ROW_BYTES;
    v.fill(0);
    for (let k = 0; k < ATOM_COUNT; k++) {
      const aOff = rowOff + k * 4;
      synthToneInto(v, dv.getUint16(aOff, true), buf[aOff + 2], buf[aOff + 3]);
    }
    rRe.fill(0); rIm.fill(0);
    for (let g = 0; g < RESID_BANDS; g++) {
      const q = buf[rowOff + 40 + g];
      if (q === 0 || residualScale === 0) continue;
      const lo = FS01_EDGES[g], hi = FS01_EDGES[g + 1];
      const bins = [];
      const bStart = Math.max(1, Math.ceil(lo / binHz));
      const bEnd = Math.min(RES_FFT >> 1, Math.ceil(hi / binHz));
      for (let b = bStart; b < bEnd; b++) {
        const f = b * binHz;
        if (f >= lo && f < hi) bins.push(b);
      }
      if (!bins.length) continue;
      const amp = (unpackLevel(q) * residualScale * RES_FFT) / Math.sqrt(2.0 * bins.length);
      for (const b of bins) {
        const ph = 2.0 * Math.PI * rng();
        const c = amp * Math.cos(ph), s = amp * Math.sin(ph);
        rRe[b] = c; rIm[b] = s;
        rRe[RES_FFT - b] = c; rIm[RES_FFT - b] = -s;
      }
    }
    fftRadix2(rRe, rIm, true);
    const base = row * HOP_10MS;
    for (let i = 0; i < WIN_20MS; i++) {
      y[base + i] += v[i] * HANN_960[i] + rRe[i] * SQRT_HANN_960[i];
      norm[base + i] += HANN_960[i];
    }
  }
  const out = new Float64Array(length);
  const padLeft = HOP_10MS >> 1;
  for (let i = 0; i < length; i++) out[i] = y[padLeft + i] / Math.max(norm[padLeft + i], 0.5);
  return out;
}
