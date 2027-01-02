/**
 * neon/fs01/fs01_codec.mjs
 *
 * Zero-dependency pure-JS reference implementation of the Astra FS01 codec:
 *   - 48,000 Hz mono, 480-sample (10 ms) hop, 960-sample (20 ms) periodic Hann window
 *   - 16-byte header: ASCII "FS01" + u32 sr + u32 sampleCount + u32 rowCount (LE)
 *   - 52 bytes per row (41.6 kbit/s):
 *       bytes  0..39: 10 independent sinusoidal atoms (u16 freq*4, u8 magCode, u8 phase256)
 *       bytes 40..51: 12 residual band RMS levels (u8 each, 200 Hz .. 12,000 Hz geometric)
 *
 * Bit-compatible with concepts/astra/fs01/free.py (no F0 field, no voicing gate).
 */

export const FS01_SR = 48000;
export const FS01_HOP = 480;
export const FS01_WIN = 2 * FS01_HOP; // 960
export const FS01_ATOMS = 10;
export const FS01_RES_BANDS = 12;
export const FS01_HEADER_BYTES = 16;
export const FS01_ROW_BYTES = 52;
export const FS01_ENC_FFT = 2048;

const TWO_PI = 2 * Math.PI;

// Periodic 960-sample Hann window (matches np.hanning(961)[:-1])
export const FS01_HANN = new Float64Array(FS01_WIN);
export const FS01_SQRT_HANN = new Float64Array(FS01_WIN);
export const FS01_T = new Float64Array(FS01_WIN);
let hannSumSq = 0;
for (let n = 0; n < FS01_WIN; n++) {
  const w = 0.5 - 0.5 * Math.cos((TWO_PI * n) / FS01_WIN);
  FS01_HANN[n] = w;
  FS01_SQRT_HANN[n] = Math.sqrt(w);
  FS01_T[n] = (n - FS01_HOP) / FS01_SR;
  hannSumSq += w * w;
}
const HANN_POWER_NORM = 2.0 / (FS01_WIN * hannSumSq);

// Geometric band edges: 400 * 30^(i/12) - 200 Hz, i = 0..12 (200 Hz .. 12,000 Hz)
export const FS01_RES_EDGES = new Float64Array(FS01_RES_BANDS + 1);
for (let i = 0; i <= FS01_RES_BANDS; i++) {
  FS01_RES_EDGES[i] = 400 * Math.pow(30, i / 12) - 200;
}

// Precompute 960-point rfft bin membership for the 12 residual bands (bin k -> k * 50 Hz)
export const FS01_RES_BIN_RANGES = [];
for (let b = 0; b < FS01_RES_BANDS; b++) {
  const lo = FS01_RES_EDGES[b];
  const hi = FS01_RES_EDGES[b + 1];
  const bins = [];
  for (let k = 0; k <= FS01_HOP; k++) {
    const hz = (k * FS01_SR) / FS01_WIN; // k * 50 Hz
    if (hz >= lo && hz < hi) bins.push(k);
  }
  FS01_RES_BIN_RANGES.push(Int32Array.from(bins));
}

export function packFs01Level(a) {
  const v = Math.round(40 * Math.log10(Math.max(1e-8, a)) + 210);
  return v <= 0 ? 0 : v >= 255 ? 255 : v;
}

export function unpackFs01Level(q) {
  return q > 0 ? Math.pow(10, (q - 210) / 40) : 0;
}

export function packFs01Freq(hz) {
  if (!(hz > 0)) return 0;
  const q = Math.round(hz * 4);
  return q <= 0 ? 0 : q >= 65535 ? 65535 : q;
}

export function packFs01Phase(rad) {
  let q = Math.round((rad * 128) / Math.PI) % 256;
  if (q < 0) q += 256;
  return q & 255;
}

// Deterministic PRNG (xoshiro128** seeded from integer)
function makeRng(seed = 108) {
  let s0 = (seed >>> 0) ^ 0x9e3779b9;
  let s1 = Math.imul(s0 ^ 0x85ebca6b, 0xc2b2ae35) >>> 0;
  let s2 = Math.imul(s1 ^ 0x27d4eb2f, 0x165667b1) >>> 0;
  let s3 = Math.imul(s2 ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  return () => {
    const t = (s1 << 9) >>> 0;
    let r = Math.imul(s1, 5) >>> 0;
    r = ((r << 7) | (r >>> 25)) >>> 0;
    r = Math.imul(r, 9) >>> 0;
    s2 ^= s0;
    s3 ^= s1;
    s1 ^= s2;
    s0 ^= s3;
    s2 ^= t;
    s3 = ((s3 << 11) | (s3 >>> 21)) >>> 0;
    return (r >>> 0) / 4294967296;
  };
}

// In-place radix-2 complex FFT (power-of-two length N)
function fftRadix2(re, im, inverse = false) {
  const N = re.length;
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let tmp = re[i]; re[i] = re[j]; re[j] = tmp;
      tmp = im[i]; im[i] = im[j]; im[j] = tmp;
    }
  }
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >> 1;
    const ang = (sign * TWO_PI) / len;
    const wRe = Math.cos(ang);
    const wIm = Math.sin(ang);
    for (let i = 0; i < N; i += len) {
      let uRe = 1.0;
      let uIm = 0.0;
      for (let j = 0; j < half; j++) {
        const a = i + j;
        const b = a + half;
        const tRe = re[b] * uRe - im[b] * uIm;
        const tIm = re[b] * uIm + im[b] * uRe;
        re[b] = re[a] - tRe;
        im[b] = im[a] - tIm;
        re[a] += tRe;
        im[a] += tIm;
        const nRe = uRe * wRe - uIm * wIm;
        uIm = uRe * wIm + uIm * wRe;
        uRe = nRe;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < N; i++) {
      re[i] /= N;
      im[i] /= N;
    }
  }
}

// Fast 960-point (64 * 15) real-input forward power spectrum and conjugate-symmetric inverse FFT
// using 15-point DFT x 64-point radix-2 FFT (Cooley-Tukey) so residual synthesis is bit-exact
// to np.fft.irfft(spec, n=960) and runs in microseconds per frame.
const M15 = 15;
const M64 = 64;
const TW960_COS = new Float64Array(M15 * M64);
const TW960_SIN = new Float64Array(M15 * M64);
for (let r = 0; r < M15; r++) {
  for (let c = 0; c < M64; c++) {
    const ang = (TWO_PI * r * c) / FS01_WIN;
    TW960_COS[r * M64 + c] = Math.cos(ang);
    TW960_SIN[r * M64 + c] = Math.sin(ang);
  }
}
const W15_COS = new Float64Array(M15 * M15);
const W15_SIN = new Float64Array(M15 * M15);
for (let p = 0; p < M15; p++) {
  for (let q = 0; q < M15; q++) {
    const ang = (TWO_PI * p * q) / M15;
    W15_COS[p * M15 + q] = Math.cos(ang);
    W15_SIN[p * M15 + q] = Math.sin(ang);
  }
}

function fft960(inRe, inIm, outRe, outIm, inverse = false) {
  // Cooley-Tukey N = 15 * 64: index n = 15*n1 + n0 (n0 in 0..14, n1 in 0..63)
  // freq k = 64*k0 + k1 (k0 in 0..14, k1 in 0..63)
  const sign = inverse ? 1 : -1;
  const midRe = new Float64Array(FS01_WIN);
  const midIm = new Float64Array(FS01_WIN);
  const bufRe = new Float64Array(M64);
  const bufIm = new Float64Array(M64);

  // Step 1: 15 independent 64-point FFTs
  for (let n0 = 0; n0 < M15; n0++) {
    for (let n1 = 0; n1 < M64; n1++) {
      const idx = n1 * M15 + n0;
      bufRe[n1] = inRe[idx];
      bufIm[n1] = inIm[idx];
    }
    fftRadix2(bufRe, bufIm, inverse);
    const base = n0 * M64;
    for (let k1 = 0; k1 < M64; k1++) {
      // Multiply by twiddle W_960^(sign * n0 * k1)
      const wr = TW960_COS[base + k1];
      const wi = sign * TW960_SIN[base + k1];
      const br = bufRe[k1];
      const bi = bufIm[k1];
      midRe[base + k1] = br * wr - bi * wi;
      midIm[base + k1] = br * wi + bi * wr;
    }
  }

  // Step 2: 64 independent 15-point DFTs
  const scale = inverse ? 1 / M15 : 1; // fftRadix2 already divided by 64 when inverse=true
  for (let k1 = 0; k1 < M64; k1++) {
    for (let k0 = 0; k0 < M15; k0++) {
      let sr = 0;
      let si = 0;
      const wBase = k0 * M15;
      for (let n0 = 0; n0 < M15; n0++) {
        const mr = midRe[n0 * M64 + k1];
        const mi = midIm[n0 * M64 + k1];
        const wr = W15_COS[wBase + n0];
        const wi = sign * W15_SIN[wBase + n0];
        sr += mr * wr - mi * wi;
        si += mr * wi + mi * wr;
      }
      const k = k0 * M64 + k1;
      outRe[k] = sr * scale;
      outIm[k] = si * scale;
    }
  }
}

/**
 * Build an FS01 binary buffer from structured row data.
 * Each row: { atoms: [{ freqHz, mag, phaseRad }, ...], resLevels: Float64Array|number[12] }
 */
export function buildFs01Bytes(rows, sampleCount = rows.length * FS01_HOP) {
  const n = rows.length;
  const totalBytes = FS01_HEADER_BYTES + n * FS01_ROW_BYTES;
  const buf = new Uint8Array(totalBytes);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  buf[0] = 0x46; // 'F'
  buf[1] = 0x53; // 'S'
  buf[2] = 0x30; // '0'
  buf[3] = 0x31; // '1'
  view.setUint32(4, FS01_SR, true);
  view.setUint32(8, sampleCount >>> 0, true);
  view.setUint32(12, n >>> 0, true);

  for (let i = 0; i < n; i++) {
    const off = FS01_HEADER_BYTES + i * FS01_ROW_BYTES;
    const row = rows[i];
    const atoms = row.atoms || [];
    for (let k = 0; k < FS01_ATOMS; k++) {
      const a = atoms[k];
      if (a && a.mag > 6e-6 && a.freqHz > 0) {
        view.setUint16(off + k * 4, packFs01Freq(a.freqHz), true);
        buf[off + k * 4 + 2] = packFs01Level(a.mag);
        buf[off + k * 4 + 3] = packFs01Phase(a.phaseRad || 0);
      }
    }
    const res = row.resLevels || [];
    for (let b = 0; b < FS01_RES_BANDS; b++) {
      const lvl = res[b] || 0;
      buf[off + 40 + b] = lvl > 0 ? packFs01Level(lvl) : 0;
    }
  }
  return buf;
}

/**
 * Validate and parse an FS01 binary buffer into header + rows.
 */
export function parseFs01Bytes(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u8.byteLength < FS01_HEADER_BYTES) {
    throw new Error("Truncated FS01 header");
  }
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8[0] !== 0x46 || u8[1] !== 0x53 || u8[2] !== 0x30 || u8[3] !== 0x31) {
    throw new Error("Invalid FS01 magic");
  }
  const sr = view.getUint32(4, true);
  const sampleCount = view.getUint32(8, true);
  const rowCount = view.getUint32(12, true);
  if (sr !== FS01_SR || sampleCount === 0 || rowCount !== Math.ceil(sampleCount / FS01_HOP)) {
    throw new Error("Invalid FS01 header");
  }
  if (u8.byteLength !== FS01_HEADER_BYTES + rowCount * FS01_ROW_BYTES) {
    throw new Error("Invalid FS01 payload size");
  }
  const rows = new Array(rowCount);
  for (let i = 0; i < rowCount; i++) {
    const off = FS01_HEADER_BYTES + i * FS01_ROW_BYTES;
    const atoms = new Array(FS01_ATOMS);
    for (let k = 0; k < FS01_ATOMS; k++) {
      const freqQ = view.getUint16(off + k * 4, true);
      const magQ = u8[off + k * 4 + 2];
      const phQ = u8[off + k * 4 + 3];
      atoms[k] = {
        freqQ,
        magQ,
        phQ,
        freqHz: freqQ * 0.25,
        mag: unpackFs01Level(magQ),
        phaseRad: (phQ * TWO_PI) / 256,
      };
    }
    const resCodes = new Uint8Array(FS01_RES_BANDS);
    const resLevels = new Float64Array(FS01_RES_BANDS);
    for (let b = 0; b < FS01_RES_BANDS; b++) {
      const q = u8[off + 40 + b];
      resCodes[b] = q;
      resLevels[b] = unpackFs01Level(q);
    }
    rows[i] = { atoms, resCodes, resLevels };
  }
  return { sr, sampleCount, rowCount, rows };
}

// Precompute gentle ear-sensitivity weighting (1.5-6 kHz vocal presence/projection band)
// Used only to rank which 10 peaks to extract when perceptualWeight=true; extracted amplitudes
// and phases remain 100% exact unweighted values -> bit-standard FS01 stream!
const FS01_PERCEPT_W = new Float64Array(402);
for (let k = 0; k <= 401; k++) {
  const hz = (k * FS01_SR) / FS01_ENC_FFT;
  FS01_PERCEPT_W[k] = 1.0 + 2.2 * Math.min(1.0, Math.pow(hz / 2200, 1.15)) * (1.0 / (1.0 + Math.pow(hz / 7800, 2)));
}

/**
 * Encode 48 kHz mono Float32Array/Float64Array PCM into an FS01 binary buffer.
 * Matches concepts/astra/fs01/free.py (2048-pt FFT greedy matching pursuit + 12-band residual).
 * Options:
 *   - perceptualWeight (boolean, default false): rank atoms 3..9 by ear-sensitivity weight so
 *     F2/F3 and 3-8 kHz vocal projection keep atoms while subtracting exact unweighted sinusoids.
 */
export function encodeFs01(pcm, options = {}) {
  const { perceptualWeight = false } = options;
  if (!pcm || !pcm.length) {
    throw new Error("Expected finite nonempty mono samples");
  }
  const length = pcm.length;
  for (let i = 0; i < length; i++) {
    if (!Number.isFinite(pcm[i])) throw new Error("Non-finite sample in input");
  }
  const n = Math.ceil(length / FS01_HOP);
  const padFront = FS01_HOP >> 1;
  const pad = new Float64Array(padFront + length + FS01_WIN);
  for (let i = 0; i < length; i++) pad[padFront + i] = pcm[i];

  const totalBytes = FS01_HEADER_BYTES + n * FS01_ROW_BYTES;
  const out = new Uint8Array(totalBytes);
  const view = new DataView(out.buffer);
  out[0] = 0x46; out[1] = 0x53; out[2] = 0x30; out[3] = 0x31;
  view.setUint32(4, FS01_SR, true);
  view.setUint32(8, length >>> 0, true);
  view.setUint32(12, n >>> 0, true);

  const z = new Float64Array(FS01_WIN);
  const fftRe = new Float64Array(FS01_ENC_FFT);
  const fftIm = new Float64Array(FS01_ENC_FFT);
  const magSpec = new Float64Array(402);
  const resInRe = new Float64Array(FS01_WIN);
  const resInIm = new Float64Array(FS01_WIN);
  const resOutRe = new Float64Array(FS01_WIN);
  const resOutIm = new Float64Array(FS01_WIN);

  for (let i = 0; i < n; i++) {
    const start = i * FS01_HOP;
    for (let s = 0; s < FS01_WIN; s++) z[s] = pad[start + s];
    const rowOff = FS01_HEADER_BYTES + i * FS01_ROW_BYTES;

    for (let aIdx = 0; aIdx < FS01_ATOMS; aIdx++) {
      fftRe.fill(0);
      fftIm.fill(0);
      for (let s = 0; s < FS01_WIN; s++) fftRe[s] = z[s] * FS01_HANN[s];
      fftRadix2(fftRe, fftIm, false);

      let bestK = 3;
      let bestScore = -1;
      for (let k = 2; k <= 400; k++) {
        const m = Math.hypot(fftRe[k], fftIm[k]);
        magSpec[k] = m;
        const score = (perceptualWeight && aIdx >= 3) ? m * FS01_PERCEPT_W[k] : m;
        if (k >= 3 && k < 400 && score > bestScore) {
          bestScore = score;
          bestK = k;
        }
      }
      const la = Math.log(magSpec[bestK - 1] + 1e-15);
      const lb = Math.log(magSpec[bestK] + 1e-15);
      const lc = Math.log(magSpec[bestK + 1] + 1e-15);
      const u = Math.max(-0.5, Math.min(0.5, (la - lc) / (2 * (la - 2 * lb + lc) + 1e-20)));
      const freqQ = Math.round((4 * (bestK + u) * FS01_SR) / FS01_ENC_FFT);
      const omega = TWO_PI * (freqQ * 0.25);

      let phRe = 0;
      let phIm = 0;
      for (let s = 0; s < FS01_WIN; s++) {
        const zw = z[s] * FS01_HANN[s];
        const ang = omega * FS01_T[s];
        phRe += zw * Math.cos(ang);
        phIm -= zw * Math.sin(ang);
      }
      phRe = (2 * phRe) / FS01_HOP;
      phIm = (2 * phIm) / FS01_HOP;
      const amp = Math.hypot(phRe, phIm);

      if (amp > 6e-6 && freqQ > 0) {
        const magQ = packFs01Level(amp);
        const phQ = packFs01Phase(Math.atan2(phIm, phRe));
        view.setUint16(rowOff + aIdx * 4, freqQ, true);
        out[rowOff + aIdx * 4 + 2] = magQ;
        out[rowOff + aIdx * 4 + 3] = phQ;
        // Subtract exactly what the decoder will synthesize
        const qAmp = unpackFs01Level(magQ);
        const qPh = (phQ * TWO_PI) / 256;
        for (let s = 0; s < FS01_WIN; s++) {
          z[s] -= qAmp * Math.cos(omega * FS01_T[s] + qPh);
        }
      }
    }

    // 12-band residual RMS via exact 960-point FFT
    for (let s = 0; s < FS01_WIN; s++) {
      resInRe[s] = z[s] * FS01_HANN[s];
      resInIm[s] = 0;
    }
    fft960(resInRe, resInIm, resOutRe, resOutIm, false);
    for (let b = 0; b < FS01_RES_BANDS; b++) {
      const bins = FS01_RES_BIN_RANGES[b];
      let sumPow = 0;
      for (let j = 0; j < bins.length; j++) {
        const k = bins[j];
        const p = (resOutRe[k] * resOutRe[k] + resOutIm[k] * resOutIm[k]) * HANN_POWER_NORM;
        sumPow += p;
      }
      out[rowOff + 40 + b] = packFs01Level(Math.sqrt(sumPow));
    }
  }
  return out;
}

/**
 * Decode an FS01 binary buffer into 48 kHz mono Float32Array PCM.
 * Options:
 *   - atomsOnly (boolean, default false): mute 12-band residual (tones-only diagnostic)
 *   - residualScale (number, default 1.0): linear scale applied to 12-band residual
 *   - seed (number, default 108): deterministic RNG seed
 */
export function decodeFs01(buf, options = {}) {
  const { atomsOnly = false, residualScale = 1.0, seed = 108 } = options;
  const parsed = parseFs01Bytes(buf);
  const { sampleCount, rowCount, rows } = parsed;

  const y = new Float64Array(rowCount * FS01_HOP + FS01_HOP);
  const norm = new Float64Array(rowCount * FS01_HOP + FS01_HOP);
  const rng = makeRng(seed);

  const specRe = new Float64Array(FS01_WIN);
  const specIm = new Float64Array(FS01_WIN);
  const resTimeRe = new Float64Array(FS01_WIN);
  const resTimeIm = new Float64Array(FS01_WIN);
  const toneBuf = new Float64Array(FS01_WIN);

  for (let i = 0; i < rowCount; i++) {
    const row = rows[i];
    toneBuf.fill(0);
    for (let k = 0; k < FS01_ATOMS; k++) {
      const a = row.atoms[k];
      if (a.magQ === 0 || a.freqQ === 0) continue;
      const amp = a.mag;
      const omega = TWO_PI * a.freqHz;
      const ph = a.phaseRad;
      // Fast oscillator recurrence per frame: cos(omega*t + ph)
      const step = omega / FS01_SR;
      const cStep = Math.cos(step);
      const sStep = Math.sin(step);
      const phi0 = omega * FS01_T[0] + ph;
      let c = Math.cos(phi0);
      let s = Math.sin(phi0);
      for (let n = 0; n < FS01_WIN; n++) {
        toneBuf[n] += amp * c;
        const nc = c * cStep - s * sStep;
        s = s * cStep + c * sStep;
        c = nc;
      }
    }

    let hasRes = false;
    if (!atomsOnly && residualScale > 0) {
      specRe.fill(0);
      specIm.fill(0);
      for (let b = 0; b < FS01_RES_BANDS; b++) {
        const bins = FS01_RES_BIN_RANGES[b];
        const lvl = row.resLevels[b] * residualScale;
        const gain = lvl > 0 ? (lvl * FS01_WIN) / Math.sqrt(2 * bins.length) : 0;
        if (gain > 0) hasRes = true;
        for (let j = 0; j < bins.length; j++) {
          const ang = TWO_PI * rng();
          if (gain > 0) {
            const k = bins[j];
            const re = gain * Math.cos(ang);
            const im = gain * Math.sin(ang);
            specRe[k] = re;
            specIm[k] = im;
            if (k > 0 && k < FS01_HOP) {
              specRe[FS01_WIN - k] = re;
              specIm[FS01_WIN - k] = -im;
            }
          }
        }
      }
      if (hasRes) {
        fft960(specRe, specIm, resTimeRe, resTimeIm, true);
      }
    }

    const base = i * FS01_HOP;
    for (let n = 0; n < FS01_WIN; n++) {
      y[base + n] += toneBuf[n] * FS01_HANN[n] + (hasRes ? resTimeRe[n] * FS01_SQRT_HANN[n] : 0);
      norm[base + n] += FS01_HANN[n];
    }
  }

  const padFront = FS01_HOP >> 1;
  const out = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const idx = padFront + i;
    out[i] = y[idx] / Math.max(norm[idx], 0.5);
  }
  return out;
}
