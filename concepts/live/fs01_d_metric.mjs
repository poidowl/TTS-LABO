/**
 * concepts/live/fs01_d_metric.mjs — Zero-Dependency Pure-JS 48 kHz FS01 Roundtrip & Effective Dimension D(t)
 *
 * Implements LIVE 0.2 §4 ("最初の研究材料と反証"):
 *   - Byte-compatible FS01 48 kHz codec (16-byte header + 52 B / 10 ms rows: 10 free sinusoids + 12 residual bands,
 *     matching origin/Astra:concepts/astra/fs01/free.py).
 *   - 48 kHz <-> 24 kHz deterministic linear-phase FIR resamplers (bridges 48 kHz research archive & 24 kHz air.rs).
 *   - Effective dimension D(t) = (sum lambda)^2 / sum(lambda^2):
 *       48 kHz, 20 ms Hann (960 samples), 5 ms hop (240 samples), 24 log-spaced bands (150 Hz .. 12 kHz),
 *       sqrt(band power ratio), centered across 17 frames (80 ms span), emitted every 20 ms (every 4 hops),
 *       missing (null) when variance == 0 or window median power < 1e-3 of utterance max frame power.
 *       Non-overlapping 17-frame blocks (step = 17 hops = 85 ms) are tagged `independent: true` so overlapping
 *       windows are never counted as independent samples.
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

/** In-place radix-2 Cooley-Tukey complex FFT (n must be power of 2). */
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
    const wRe = Math.cos(ang);
    const wIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let curRe = 1.0;
      let curIm = 0.0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * curRe - im[i + j + half] * curIm;
        const vIm = re[i + j + half] * curIm + im[i + j + half] * curRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nxtRe = curRe * wRe - curIm * wIm;
        curIm = curRe * wIm + curIm * wRe;
        curRe = nxtRe;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

function makePeriodicHann(n) {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  }
  return w;
}

const HANN_960 = makePeriodicHann(WIN_20MS);
const SQRT_HANN_960 = Float64Array.from(HANN_960, (v) => Math.sqrt(v));
const HANN_960_ENERGY = HANN_960.reduce((acc, v) => acc + v * v, 0);
const T_VEC = Float64Array.from({ length: WIN_20MS }, (_, i) => (i - HOP_10MS) / SR_48K);

// FS01 12 residual band edges: 400 * 30^(i/12) - 200 Hz (i = 0..12) on 960-pt rfft grid (50 Hz/bin).
const FS01_EDGES = Float64Array.from({ length: RESID_BANDS + 1 }, (_, i) => 400.0 * Math.pow(30.0, i / 12.0) - 200.0);

function packLevel(a) {
  return clamp(Math.round(40.0 * Math.log10(Math.max(1e-8, a)) + 210.0), 0, 255);
}

function unpackLevel(q) {
  return q === 0 ? 0.0 : Math.pow(10.0, (q - 210.0) / 40.0);
}

function synthToneInto(dst, freqQHz, magCode, phaseCode, scale = 1.0) {
  if (magCode === 0) return;
  const amp = unpackLevel(magCode) * scale;
  const fHz = freqQHz * 0.25;
  const ph0 = phaseCode / 256.0;
  for (let i = 0; i < WIN_20MS; i++) {
    dst[i] += amp * Math.cos(2.0 * Math.PI * (fHz * T_VEC[i] + ph0));
  }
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

/**
 * Encode 48 kHz mono Float64/Float32 samples into an FS01 binary Uint8Array
 * (16-byte header + 52 bytes per 10 ms hop).
 */
export function encodeFs01(samples48k) {
  if (!samples48k || samples48k.length === 0) {
    throw new Error("Expected non-empty 48 kHz mono samples");
  }
  const len = samples48k.length;
  for (let i = 0; i < len; i++) {
    if (!Number.isFinite(samples48k[i])) throw new Error(`Non-finite sample at index ${i}`);
  }
  const nRows = Math.ceil(len / HOP_10MS);
  const padLeft = HOP_10MS >> 1;
  const padRight = HOP_10MS * 2;
  const pad = new Float64Array(padLeft + len + padRight);
  for (let i = 0; i < len; i++) pad[padLeft + i] = samples48k[i];

  const out = new Uint8Array(HEADER_BYTES + nRows * ROW_BYTES);
  const dv = new DataView(out.buffer);
  out[0] = 0x46; out[1] = 0x53; out[2] = 0x30; out[3] = 0x31; // "FS01"
  dv.setUint32(4, SR_48K, true);
  dv.setUint32(8, len, true);
  dv.setUint32(12, nRows, true);

  const z = new Float64Array(WIN_20MS);
  const re = new Float64Array(FFT_N);
  const im = new Float64Array(FFT_N);
  const mag = new Float64Array((FFT_N >> 1) + 1);
  const toneBuf = new Float64Array(WIN_20MS);
  // 1024-pt FFT (pad 960 -> 1024) for fast residual band energy integration
  const RES_FFT = 1024;
  const rRe = new Float64Array(RES_FFT);
  const rIm = new Float64Array(RES_FFT);

  for (let row = 0; row < nRows; row++) {
    const base = row * HOP_10MS;
    for (let i = 0; i < WIN_20MS; i++) z[i] = pad[base + i];
    const rowOff = HEADER_BYTES + row * ROW_BYTES;

    for (let kAtom = 0; kAtom < ATOM_COUNT; kAtom++) {
      re.fill(0);
      im.fill(0);
      for (let i = 0; i < WIN_20MS; i++) re[i] = z[i] * HANN_960[i];
      fftRadix2(re, im, false);

      let bestBin = 3;
      let bestVal = -1.0;
      for (let b = 3; b <= 400; b++) {
        const m = Math.hypot(re[b], im[b]);
        mag[b] = m;
        if (b < 400 && m > bestVal) {
          bestVal = m;
          bestBin = b;
        }
      }
      mag[2] = Math.hypot(re[2], im[2]);

      const a = Math.log(mag[bestBin - 1] + 1e-15);
      const b = Math.log(mag[bestBin] + 1e-15);
      const c = Math.log(mag[bestBin + 1] + 1e-15);
      const u = clamp((a - c) / (2.0 * (a - 2.0 * b + c) + 1e-20), -0.5, 0.5);
      const freqQHz = clamp(Math.round((4.0 * (bestBin + u) * SR_48K) / FFT_N), 0, 65535);
      const fHz = freqQHz * 0.25;

      let phRe = 0.0;
      let phIm = 0.0;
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
        const rawPh = Math.round((Math.atan2(phIm, phRe) * 128.0) / Math.PI);
        outPhase = ((rawPh % 256) + 256) % 256;
      }
      const atomOff = rowOff + kAtom * 4;
      dv.setUint16(atomOff, outFreq, true);
      out[atomOff + 2] = outMag;
      out[atomOff + 3] = outPhase;

      if (outMag > 0) {
        toneBuf.fill(0);
        synthToneInto(toneBuf, outFreq, outMag, outPhase, 1.0);
        for (let i = 0; i < WIN_20MS; i++) z[i] -= toneBuf[i];
      }
    }

    rRe.fill(0);
    rIm.fill(0);
    for (let i = 0; i < WIN_20MS; i++) rRe[i] = z[i] * HANN_960[i];
    fftRadix2(rRe, rIm, false);
    const normScale = 2.0 / (RES_FFT * HANN_960_ENERGY);
    const binHz = SR_48K / RES_FFT;

    for (let g = 0; g < RESID_BANDS; g++) {
      const lo = FS01_EDGES[g];
      const hi = FS01_EDGES[g + 1];
      let pSum = 0.0;
      const bStart = Math.max(1, Math.ceil(lo / binHz));
      const bEnd = Math.min(RES_FFT >> 1, Math.ceil(hi / binHz));
      for (let b = bStart; b < bEnd; b++) {
        const f = b * binHz;
        if (f >= lo && f < hi) {
          pSum += (rRe[b] * rRe[b] + rIm[b] * rIm[b]) * normScale;
        }
      }
      out[rowOff + 40 + g] = packLevel(Math.sqrt(pSum));
    }
  }
  return out;
}

/**
 * Decode an FS01 Uint8Array back into 48 kHz mono Float64Array samples.
 */
export function decodeFs01(buf, { seed = 108, residualScale = 1.0 } = {}) {
  if (!buf || buf.byteLength < HEADER_BYTES) throw new Error("Truncated FS01 header");
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const magic = String.fromCharCode(buf[0], buf[1], buf[2], buf[3]);
  const sr = dv.getUint32(4, true);
  const length = dv.getUint32(8, true);
  const nRows = dv.getUint32(12, true);
  if (magic !== "FS01" || sr !== SR_48K || length === 0 || nRows !== Math.ceil(length / HOP_10MS)) {
    throw new Error("Invalid FS01 header");
  }
  if (buf.byteLength !== HEADER_BYTES + nRows * ROW_BYTES) {
    throw new Error("Invalid FS01 payload size");
  }

  const RES_FFT = 1024;
  const binHz = SR_48K / RES_FFT;
  const y = new Float64Array(nRows * HOP_10MS + WIN_20MS);
  const norm = new Float64Array(y.length);
  const v = new Float64Array(WIN_20MS);
  const rRe = new Float64Array(RES_FFT);
  const rIm = new Float64Array(RES_FFT);
  const rng = makeMulberry32(seed);

  for (let row = 0; row < nRows; row++) {
    const rowOff = HEADER_BYTES + row * ROW_BYTES;
    v.fill(0);
    for (let k = 0; k < ATOM_COUNT; k++) {
      const aOff = rowOff + k * 4;
      const freqQHz = dv.getUint16(aOff, true);
      const magCode = buf[aOff + 2];
      const phaseCode = buf[aOff + 3];
      synthToneInto(v, freqQHz, magCode, phaseCode, 1.0);
    }

    rRe.fill(0);
    rIm.fill(0);
    for (let g = 0; g < RESID_BANDS; g++) {
      const q = buf[rowOff + 40 + g];
      if (q === 0 || residualScale === 0) continue;
      const lo = FS01_EDGES[g];
      const hi = FS01_EDGES[g + 1];
      const binsInGroup = [];
      const bStart = Math.max(1, Math.ceil(lo / binHz));
      const bEnd = Math.min(RES_FFT >> 1, Math.ceil(hi / binHz));
      for (let b = bStart; b < bEnd; b++) {
        const f = b * binHz;
        if (f >= lo && f < hi) binsInGroup.push(b);
      }
      if (binsInGroup.length === 0) continue;
      const amp = (unpackLevel(q) * residualScale * RES_FFT) / Math.sqrt(2.0 * binsInGroup.length);
      for (const b of binsInGroup) {
        const ph = 2.0 * Math.PI * rng();
        const c = amp * Math.cos(ph);
        const s = amp * Math.sin(ph);
        rRe[b] = c;
        rIm[b] = s;
        rRe[RES_FFT - b] = c;
        rIm[RES_FFT - b] = -s;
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
  for (let i = 0; i < length; i++) {
    out[i] = y[padLeft + i] / Math.max(norm[padLeft + i], 0.5);
  }
  return out;
}

/** Deterministic 31-tap windowed-sinc 2x upsampler (24 kHz -> 48 kHz) & 2:1 decimator (48 kHz -> 24 kHz). */
const HALF_BAND_TAPS = (() => {
  const M = 15; // half-length; odd taps in 2x polyphase
  const taps = new Float64Array(2 * M + 1);
  for (let k = -M; k <= M; k++) {
    const sinc = k === 0 ? 0.5 : Math.sin(0.5 * Math.PI * k) / (Math.PI * k);
    const win = 0.54 + 0.46 * Math.cos((Math.PI * k) / M);
    taps[k + M] = sinc * win;
  }
  const sum = taps.reduce((a, b) => a + b, 0);
  for (let i = 0; i < taps.length; i++) taps[i] /= sum;
  return taps;
})();

export function upsample24kTo48k(samples24k) {
  const n = samples24k.length;
  const out = new Float64Array(n * 2);
  const M = 15;
  for (let i = 0; i < out.length; i++) {
    let acc = 0.0;
    for (let t = -M; t <= M; t++) {
      const src2 = i - t;
      if ((src2 & 1) === 0) {
        const idx = src2 >> 1;
        if (idx >= 0 && idx < n) acc += samples24k[idx] * HALF_BAND_TAPS[t + M] * 2.0;
      }
    }
    out[i] = acc;
  }
  return out;
}

export function downsample48kTo24k(samples48k) {
  const nOut = samples48k.length >> 1;
  const out = new Float64Array(nOut);
  const M = 15;
  for (let i = 0; i < nOut; i++) {
    const center = i * 2;
    let acc = 0.0;
    for (let t = -M; t <= M; t++) {
      const idx = center - t;
      if (idx >= 0 && idx < samples48k.length) {
        acc += samples48k[idx] * HALF_BAND_TAPS[t + M];
      }
    }
    out[i] = acc;
  }
  return out;
}

function medianOfSortedCopy(arr) {
  if (!arr.length) return 0.0;
  const s = Float64Array.from(arr).sort();
  const mid = s.length >> 1;
  return (s.length & 1) === 1 ? s[mid] : 0.5 * (s[mid - 1] + s[mid]);
}

/**
 * Compute LIVE 0.2 §4 Effective Dimension trajectory D(t) = (sum lambda)^2 / sum(lambda^2):
 *   - 48 kHz mono input
 *   - 20 ms Hann window (960 samples), 5 ms step (240 samples)
 *   - 24 log-spaced bands from 150 Hz to 12 kHz; feature = sqrt(band_power / total_frame_power)
 *   - Centered across 17 frames (80 ms span), evaluated every 20 ms (every 4th 5 ms hop)
 *   - Missing (`d: null`) when local variance == 0 or window median frame power < 1e-3 of max frame power
 *   - `independent: true` every 17 hops (85 ms non-overlapping blocks) so overlapping windows are not double-counted.
 */
export function computeEffectiveDimensionTrajectory(samples48k) {
  const HOP_5MS = 240;
  const N_BANDS = 24;
  const SPAN_FRAMES = 17;
  const STEP_HOPS = 4; // 20 ms output step
  const F_LO = 150.0;
  const F_HI = 12000.0;

  if (samples48k.length < WIN_20MS) {
    return { points: [], maxFramePower: 0, spec24: [], hopMs: 20 };
  }

  const edges = Float64Array.from({ length: N_BANDS + 1 }, (_, i) =>
    F_LO * Math.pow(F_HI / F_LO, i / N_BANDS)
  );
  const FFT_D = 1024;
  const binHz = SR_48K / FFT_D;
  const bandBins = Array.from({ length: N_BANDS }, (_, b) => {
    const lo = edges[b];
    const hi = edges[b + 1];
    const list = [];
    for (let k = 1; k <= FFT_D >> 1; k++) {
      const f = k * binHz;
      if (f >= lo && f < hi) list.push(k);
    }
    return list;
  });

  const nFrames = Math.floor((samples48k.length - WIN_20MS) / HOP_5MS) + 1;
  const feats = new Array(nFrames);
  const framePowers = new Float64Array(nFrames);
  const flux = new Float64Array(nFrames);
  const re = new Float64Array(FFT_D);
  const im = new Float64Array(FFT_D);

  let maxFramePower = 0.0;
  for (let f = 0; f < nFrames; f++) {
    const off = f * HOP_5MS;
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < WIN_20MS; i++) re[i] = samples48k[off + i] * HANN_960[i];
    fftRadix2(re, im, false);

    const bandPow = new Float64Array(N_BANDS);
    let totPow = 0.0;
    for (let b = 0; b < N_BANDS; b++) {
      let p = 0.0;
      for (const k of bandBins[b]) p += re[k] * re[k] + im[k] * im[k];
      bandPow[b] = p;
      totPow += p;
    }
    framePowers[f] = totPow;
    if (totPow > maxFramePower) maxFramePower = totPow;

    const vec = new Float64Array(N_BANDS);
    if (totPow > 1e-20) {
      for (let b = 0; b < N_BANDS; b++) vec[b] = Math.sqrt(bandPow[b] / totPow);
    }
    feats[f] = vec;
    if (f > 0) {
      let df = 0.0;
      const prev = feats[f - 1];
      for (let b = 0; b < N_BANDS; b++) {
        const d = vec[b] - prev[b];
        df += d * d;
      }
      flux[f] = Math.sqrt(df);
    }
  }

  const powerFloor = maxFramePower * 1e-3;
  const points = [];
  const spec24 = [];
  let nextIndependentStart = 0;

  for (let start = 0; start + SPAN_FRAMES <= nFrames; start += STEP_HOPS) {
    const centerFrame = start + (SPAN_FRAMES >> 1);
    const timeMs = Math.round(((centerFrame * HOP_5MS + (WIN_20MS >> 1)) * 1000) / SR_48K);
    const winPowers = framePowers.subarray(start, start + SPAN_FRAMES);
    const medPow = medianOfSortedCopy(winPowers);

    const independent = start >= nextIndependentStart;
    if (independent) nextIndependentStart = start + SPAN_FRAMES;

    // Classify region from local spectral flux (consonant boundary vs steady vowel center)
    let localFlux = 0.0;
    for (let j = -1; j <= 1; j++) {
      const idx = clamp(centerFrame + j, 0, nFrames - 1);
      localFlux += flux[idx] / 3.0;
    }
    spec24.push(Array.from(feats[centerFrame], (v) => Number(v.toFixed(4))));

    if (maxFramePower <= 0 || medPow < powerFloor) {
      points.push({ timeMs, d: null, missing: true, region: "silent", flux: Number(localFlux.toFixed(5)), independent });
      continue;
    }

    // Center 17 x 24 matrix across the 17 time points
    const mean = new Float64Array(N_BANDS);
    for (let t = 0; t < SPAN_FRAMES; t++) {
      const row = feats[start + t];
      for (let b = 0; b < N_BANDS; b++) mean[b] += row[b] / SPAN_FRAMES;
    }
    const X = Array.from({ length: SPAN_FRAMES }, (_, t) => {
      const row = feats[start + t];
      const c = new Float64Array(N_BANDS);
      for (let b = 0; b < N_BANDS; b++) c[b] = row[b] - mean[b];
      return c;
    });

    // Exact participation ratio D = (tr G)^2 / ||G||_F^2 where G = X X^T (17 x 17 Gram matrix)
    let trG = 0.0;
    let frobG2 = 0.0;
    for (let i = 0; i < SPAN_FRAMES; i++) {
      const xi = X[i];
      for (let j = 0; j < SPAN_FRAMES; j++) {
        const xj = X[j];
        let dot = 0.0;
        for (let b = 0; b < N_BANDS; b++) dot += xi[b] * xj[b];
        if (i === j) trG += dot;
        frobG2 += dot * dot;
      }
    }

    if (trG <= 1e-15 || frobG2 <= 1e-30) {
      points.push({ timeMs, d: null, missing: true, region: "flat", flux: Number(localFlux.toFixed(5)), independent });
      continue;
    }

    const dVal = (trG * trG) / frobG2;
    points.push({
      timeMs,
      d: Number(dVal.toFixed(6)),
      missing: false,
      flux: Number(localFlux.toFixed(5)),
      independent,
    });
  }

  // Assign data-driven region tags (top third active flux = consonant_boundary, bottom third = vowel_center)
  const activeFlux = points.filter((p) => !p.missing).map((p) => p.flux).sort((a, b) => a - b);
  const qLo = activeFlux.length >= 3 ? activeFlux[Math.floor(activeFlux.length * 0.33)] : 0.04;
  const qHi = activeFlux.length >= 3 ? activeFlux[Math.floor(activeFlux.length * 0.67)] : 0.09;
  for (const p of points) {
    if (p.missing) continue;
    if (p.flux >= qHi) {
      p.region = "consonant_boundary";
      p.uncertaintyMs = 10;
    } else if (p.flux <= qLo) {
      p.region = "vowel_center";
      p.uncertaintyMs = 5;
    } else {
      p.region = "transition";
      p.uncertaintyMs = 15;
    }
  }

  return { points, maxFramePower, spec24, hopMs: 20, boundaryCriterion: "spectral_flux_tertiles_24band" };
}

/**
 * Align roundtrip waveform delay against original (±240 samples = ±5 ms search) and compare D(t) changes
 * across independent non-overlapping windows at consonant boundaries vs vowel centers.
 */
export function compareOriginalAndFs01Roundtrip(orig48k, rt48k) {
  const maxLag = 240;
  const probeLen = Math.min(orig48k.length, rt48k.length, SR_48K * 2);
  let bestLag = 0;
  let bestCorr = -Infinity;
  for (let lag = -maxLag; lag <= maxLag; lag += 4) {
    let dot = 0.0;
    for (let i = maxLag; i < probeLen - maxLag; i += 4) {
      dot += orig48k[i] * rt48k[i + lag];
    }
    if (dot > bestCorr) {
      bestCorr = dot;
      bestLag = lag;
    }
  }
  const alignedRt = new Float64Array(orig48k.length);
  for (let i = 0; i < orig48k.length; i++) {
    const j = i + bestLag;
    alignedRt[i] = j >= 0 && j < rt48k.length ? rt48k[j] : 0.0;
  }

  const dOrig = computeEffectiveDimensionTrajectory(orig48k);
  const dRt = computeEffectiveDimensionTrajectory(alignedRt);
  const n = Math.min(dOrig.points.length, dRt.points.length);

  const boundaryDiffs = [];
  const centerDiffs = [];
  const allIndependentDiffs = [];

  for (let i = 0; i < n; i++) {
    const a = dOrig.points[i];
    const b = dRt.points[i];
    if (a.missing || b.missing || a.d === null || b.d === null) continue;
    const absDelta = Math.abs(b.d - a.d);
    if (a.independent) {
      allIndependentDiffs.push(absDelta);
      if (a.region === "consonant_boundary") boundaryDiffs.push(absDelta);
      if (a.region === "vowel_center") centerDiffs.push(absDelta);
    }
  }

  const mean = (arr) => (arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : null);
  const boundaryMeanDelta = mean(boundaryDiffs);
  const centerMeanDelta = mean(centerDiffs);
  const counterexampleTriggered =
    boundaryMeanDelta !== null && centerMeanDelta !== null ? centerMeanDelta >= boundaryMeanDelta : null;

  return {
    alignedLagSamples: bestLag,
    alignedLagMs: Number(((bestLag * 1000) / SR_48K).toFixed(3)),
    totalWindows: n,
    missingOrig: dOrig.points.filter((p) => p.missing).length,
    missingRt: dRt.points.filter((p) => p.missing).length,
    independentValidCount: allIndependentDiffs.length,
    boundaryIndependentCount: boundaryDiffs.length,
    centerIndependentCount: centerDiffs.length,
    boundaryMeanAbsDeltaD: boundaryMeanDelta !== null ? Number(boundaryMeanDelta.toFixed(6)) : null,
    centerMeanAbsDeltaD: centerMeanDelta !== null ? Number(centerMeanDelta.toFixed(6)) : null,
    counterexampleTriggered,
    boundaryCriterion: dOrig.boundaryCriterion,
    dOrigPoints: dOrig.points,
    dRtPoints: dRt.points,
    spec24Orig: dOrig.spec24,
  };
}
