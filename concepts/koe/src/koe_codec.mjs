/**
 * koe-renderer v0.3.0 (Round 1: Ear-Referenced .koe Codec & 1D Renderer)
 * Zero dependencies, 0 KB recorded samples, 0 KB neural weights.
 *
 * What .koe stores ("耳を基準にした情報量" — 52 Bytes / 10ms = 5.2 KB/s):
 *   - f0          (2B, Uint16, 1/32 Hz units; 0 = unvoiced)
 *   - attackTilt  (1B, Uint8, front-5ms vs back-5ms energy ratio for crisp /p,t,k/ transients)
 *   - shimmer     (1B, Uint8, cycle-to-cycle amplitude roughness for human/aged texture)
 *   - voicedErb   (28B, Uint8[28], 0.5 dB steps [-95..+32.5 dB] across 28 cochlear ERB bands 70..10800 Hz)
 *   - lowPhase    (8B, Uint8[8], auditory-nerve H1..H8 glottal phase residual over minimum-phase [-pi..pi))
 *   - airErb      (12B, Uint8[12], 0.5 dB steps [-95..+32.5 dB] across 12 cochlear ERB breath/frication bands)
 *
 * File header (16 Bytes):
 *   "KOE1" (4B) | version=1 (2B) | origSampleRate (4B) | totalSamples (4B) | hopSamples (2B)
 */

export const KOE_MAGIC = 'KOE1';
export const KOE_VERSION = 1;
export const N_VOICED_ERB = 28;
export const N_LOW_PHASE = 8; // H1..H8 glottal phase offset relative to causal minimum-phase
export const N_AIR_ERB = 12;
export const FRAME_BYTES = 2 + 1 + 1 + N_VOICED_ERB + N_LOW_PHASE + N_AIR_ERB; // 52 Bytes
export const HEADER_BYTES = 16;

const DB_FLOOR = -95.0;
const DB_STEP = 0.5;
const AIR_FFT_N = 512;
const MP_N = 512;

export function hzToErb(f) {
  return 21.4 * Math.log10(1.0 + 0.00437 * Math.max(1.0, f));
}

export function erbToHz(e) {
  return (Math.pow(10.0, e / 21.4) - 1.0) / 0.00437;
}

export const VOICED_ERB_MIN = hzToErb(70.0);
export const VOICED_ERB_MAX = hzToErb(10800.0);
export const VOICED_ERB_GRID = new Float64Array(N_VOICED_ERB);
export const VOICED_HZ_GRID = new Float64Array(N_VOICED_ERB);
for (let i = 0; i < N_VOICED_ERB; i++) {
  VOICED_ERB_GRID[i] = VOICED_ERB_MIN + (VOICED_ERB_MAX - VOICED_ERB_MIN) * (i / (N_VOICED_ERB - 1));
  VOICED_HZ_GRID[i] = erbToHz(VOICED_ERB_GRID[i]);
}

export const AIR_ERB_MIN = hzToErb(70.0);
export const AIR_ERB_MAX = hzToErb(11000.0);
export const AIR_ERB_GRID = new Float64Array(N_AIR_ERB);
export const AIR_HZ_GRID = new Float64Array(N_AIR_ERB);
for (let i = 0; i < N_AIR_ERB; i++) {
  AIR_ERB_GRID[i] = AIR_ERB_MIN + (AIR_ERB_MAX - AIR_ERB_MIN) * (i / (N_AIR_ERB - 1));
  AIR_HZ_GRID[i] = erbToHz(AIR_ERB_GRID[i]);
}

function dbToQ(db) {
  const q = Math.round((db - DB_FLOOR) / DB_STEP);
  return q < 0 ? 0 : q > 255 ? 255 : q;
}
function qToDb(q) {
  return DB_FLOOR + q * DB_STEP;
}
function wrapPi(a) {
  let x = (a + Math.PI) % (2.0 * Math.PI);
  if (x < 0) x += 2.0 * Math.PI;
  return x - Math.PI;
}

export function fftRadix2(re, im, inverse) {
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
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (inverse ? 2.0 : -2.0) * Math.PI / len;
    const wlenRe = Math.cos(ang), wlenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1.0, wIm = 0.0;
      const half = len >> 1;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j], uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nwRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nwRe;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }
}

function interpLinearGrid(xMin, xMax, arr, x) {
  const n = arr.length;
  if (x <= xMin) return arr[0];
  if (x >= xMax) return arr[n - 1];
  const pos = ((x - xMin) / (xMax - xMin)) * (n - 1);
  const i0 = Math.floor(pos);
  const fr = pos - i0;
  return i0 >= n - 1 ? arr[n - 1] : arr[i0] * (1.0 - fr) + arr[i0 + 1] * fr;
}

function interpMonotonePoints(xs, ys, queryGrid) {
  const out = new Float64Array(queryGrid.length);
  const m = xs.length;
  if (m === 0) { out.fill(DB_FLOOR); return out; }
  if (m === 1) { out.fill(ys[0]); return out; }
  let j = 0;
  for (let i = 0; i < queryGrid.length; i++) {
    const q = queryGrid[i];
    if (q <= xs[0]) {
      out[i] = ys[0] - Math.max(0.0, (xs[0] - q) * 3.0);
    } else if (q >= xs[m - 1]) {
      out[i] = ys[m - 1] - Math.max(0.0, (q - xs[m - 1]) * 4.0);
    } else {
      while (j + 1 < m - 1 && xs[j + 1] < q) j++;
      const t = (q - xs[j]) / Math.max(1e-9, xs[j + 1] - xs[j]);
      out[i] = ys[j] * (1.0 - t) + ys[j + 1] * t;
    }
  }
  return out;
}

export function computeMinimumPhaseGrid(voicedDb, sr) {
  const half = MP_N >> 1;
  const re = new Float64Array(MP_N);
  const im = new Float64Array(MP_N);
  const lnScale = Math.LN10 / 20.0;
  for (let k = 0; k <= half; k++) {
    const f = (k * sr) / MP_N;
    const e = hzToErb(Math.max(40.0, f));
    const db = interpLinearGrid(VOICED_ERB_MIN, VOICED_ERB_MAX, voicedDb, e);
    const lnMag = db * lnScale;
    re[k] = lnMag;
    if (k > 0 && k < half) re[MP_N - k] = lnMag;
  }
  fftRadix2(re, im, true);
  im.fill(0.0);
  for (let n = 1; n < half; n++) re[n] *= 2.0;
  for (let n = half + 1; n < MP_N; n++) re[n] = 0.0;
  fftRadix2(re, im, false);
  return im.subarray(0, half + 1);
}

function evalMinPhaseAt(mpGrid, freqHz, sr) {
  const half = MP_N >> 1;
  const bin = Math.max(0.0, Math.min(half, (freqHz * MP_N) / sr));
  const i0 = Math.floor(bin), fr = bin - i0;
  return i0 >= half ? mpGrid[half] : mpGrid[i0] * (1.0 - fr) + mpGrid[i0 + 1] * fr;
}

function buildAirSpectralWeights(sr) {
  const half = AIR_FFT_N >> 1;
  const binErbs = new Float64Array(half + 1);
  for (let i = 0; i <= half; i++) binErbs[i] = hzToErb((i * sr) / AIR_FFT_N);
  const weights = Array.from({ length: N_AIR_ERB }, () => new Float64Array(half + 1));
  const weightSum = new Float64Array(N_AIR_ERB);
  const step = (AIR_ERB_MAX - AIR_ERB_MIN) / (N_AIR_ERB - 1);

  for (let i = 1; i < half; i++) {
    const f = (i * sr) / AIR_FFT_N;
    if (f < 55.0 || f > 11500.0) continue;
    const e = binErbs[i];
    for (let b = 0; b < N_AIR_ERB; b++) {
      const dist = Math.abs(e - AIR_ERB_GRID[b]) / step;
      if (dist < 1.0) {
        const w = 1.0 - dist;
        weights[b][i] = w;
        weightSum[b] += w;
      }
    }
  }
  return { weights, weightSum, binErbs };
}

function sampleCubic(pcm, pos) {
  const n = pcm.length;
  const i1 = Math.floor(pos);
  const fr = pos - i1;
  const p0 = pcm[Math.max(0, Math.min(n - 1, i1 - 1))];
  const p1 = pcm[Math.max(0, Math.min(n - 1, i1))];
  const p2 = pcm[Math.max(0, Math.min(n - 1, i1 + 1))];
  const p3 = pcm[Math.max(0, Math.min(n - 1, i1 + 2))];
  return p1 + 0.5 * fr * (p2 - p0 + fr * (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3 + fr * (3.0 * (p1 - p2) + p3 - p0)));
}

function trackPitch(pcm, sr, hop) {
  const nFrames = Math.max(1, Math.ceil(pcm.length / hop));
  const win = Math.round(0.032 * sr);
  const tauMin = Math.max(2, Math.floor(sr / 650.0));
  const tauMax = Math.min(Math.floor(win / 2) - 2, Math.ceil(sr / 68.0));
  let fftN = 1;
  while (fftN < win * 2) fftN <<= 1;

  const rawF0 = new Float64Array(nFrames);
  const csum = new Float64Array(win + 1);
  const re0 = new Float64Array(fftN), im0 = new Float64Array(fftN);
  const reS = new Float64Array(fftN), imS = new Float64Array(fftN);
  const cmndf = new Float64Array(tauMax + 1);

  for (let k = 0; k < nFrames; k++) {
    const c = k * hop + (hop >> 1);
    const s = Math.max(0, Math.min(pcm.length - win, c - (win >> 1)));
    const avail = Math.min(win, pcm.length - s);
    if (avail <= tauMax + 16) continue;
    const n = avail - tauMax;

    csum[0] = 0.0;
    for (let i = 0; i < avail; i++) {
      const v = pcm[s + i];
      csum[i + 1] = csum[i] + v * v;
    }
    const e0 = csum[n];
    if (e0 < 1e-8) continue;

    re0.fill(0); im0.fill(0); reS.fill(0); imS.fill(0);
    for (let i = 0; i < n; i++) re0[i] = pcm[s + i];
    for (let i = 0; i < avail; i++) reS[i] = pcm[s + i];
    fftRadix2(re0, im0, false);
    fftRadix2(reS, imS, false);
    for (let i = 0; i < fftN; i++) {
      const a = re0[i], b = -im0[i];
      const c2 = reS[i], d2 = imS[i];
      re0[i] = a * c2 - b * d2;
      im0[i] = a * d2 + b * c2;
    }
    fftRadix2(re0, im0, true);

    cmndf[0] = 1.0;
    let run = 0.0;
    for (let tau = 1; tau <= tauMax; tau++) {
      const eTau = csum[tau + n] - csum[tau];
      const d = Math.max(0.0, e0 + eTau - 2.0 * re0[tau]);
      run += d;
      cmndf[tau] = run > 1e-12 ? (d * tau) / run : 1.0;
    }

    let best = 0;
    for (let tau = tauMin; tau < tauMax; tau++) {
      if (cmndf[tau] < 0.22 && cmndf[tau] <= cmndf[tau - 1] && cmndf[tau] <= cmndf[tau + 1]) {
        best = tau; break;
      }
    }
    if (best === 0) {
      let minV = 1e9, minIdx = tauMin;
      for (let tau = tauMin; tau < tauMax; tau++) {
        if (cmndf[tau] < minV) { minV = cmndf[tau]; minIdx = tau; }
      }
      if (minV < 0.34) best = minIdx;
    }
    if (best > 0) {
      const y0 = cmndf[best - 1], y1 = cmndf[best], y2 = cmndf[best + 1];
      const den = 2.0 * (2.0 * y1 - y0 - y2);
      const sh = Math.abs(den) > 1e-12 ? Math.max(-0.5, Math.min(0.5, (y0 - y2) / den)) : 0.0;
      rawF0[k] = sr / (best + sh);
    }
  }

  const f0 = Float64Array.from(rawF0);
  for (let k = 1; k < nFrames - 1; k++) {
    if (f0[k] > 0 && f0[k - 1] === 0 && f0[k + 1] === 0) {
      f0[k] = 0.0;
    } else if (f0[k] > 0 && f0[k - 1] > 0 && f0[k + 1] > 0) {
      const a = f0[k - 1], b = f0[k], c = f0[k + 1];
      const med = a < b ? (b < c ? b : (a < c ? c : a)) : (a < c ? a : (b < c ? c : b));
      if (Math.abs(Math.log2(b / med)) > 0.42) f0[k] = med;
    }
  }
  return f0;
}

/**
 * Encode PCM Float32Array (.wav) -> Uint8Array (.koe binary)
 */
export function encodeWavToKoe(pcm, sr, options = {}) {
  const hop = Math.max(1, Math.round(0.010 * sr)); // 10 ms frame = 100 fps
  const nFrames = Math.max(1, Math.ceil(pcm.length / hop));
  // Optional input from a synthesizer. Keep the local period refinement
  // and weak-period rejection. Zero marks a planned unvoiced row.
  const guide = options?.pitchGuide;
  if (guide != null && (guide.length !== nFrames ||
      !Array.from(guide).every(f => f === 0 || (Number.isFinite(f) && f >= 68 && f <= Math.min(650, sr/8))))) {
    throw new RangeError('Expected a guide in Hz with one pitch or zero per row');
  }
  const f0Track = guide ?? trackPitch(pcm, sr, hop);
  const useHann = options?.cycleWindow === 'hann4';
  if (options?.cycleWindow != null && !useHann && options.cycleWindow !== 'pair') {
    throw new RangeError('Expected a pair or hann4 window');
  }

  const aperiodic = new Float32Array(pcm.length);
  const frames = [];

  // Running smooth phase state across contiguous voiced segments (eliminates 10ms FM phase warble!)
  const smoothRelPh = new Float64Array(N_LOW_PHASE);
  let wasVoiced = false;

  for (let k = 0; k < nFrames; k++) {
    const s0 = k * hop;
    const e0 = Math.min(pcm.length, s0 + hop);
    const len = e0 - s0;
    const mid = s0 + (len >> 1);
    let f0 = f0Track[k];

    let eFront = 1e-12, eBack = 1e-12;
    const halfLen = Math.max(1, len >> 1);
    for (let i = 0; i < len; i++) {
      const v = pcm[s0 + i];
      if (i < halfLen) eFront += v * v;
      else eBack += v * v;
    }
    const tiltRatio = eFront / (eFront + eBack);
    const attackTiltQ = Math.max(0, Math.min(255, Math.round(tiltRatio * 255.0)));

    const voicedErbQ = new Uint8Array(N_VOICED_ERB);
    const lowPhaseQ = new Uint8Array(N_LOW_PHASE);
    let shimmerQ = 0;

    // The tracker normally handles silence. A supplied pitch can precede
    // the actual onset. In a zero-energy row the two-column fit below is
    // singular and would otherwise choose its fallback coefficients.
    if (guide != null && f0 > 0 && eFront + eBack <= 2e-12) f0 = 0;
    if (f0 > 0) {
      let T0 = sr / f0;
      let bestCorr = -1e9, bestT0 = T0;
      for (let d = -1.2; d <= 1.201; d += 0.3) {
        const cand = T0 + d;
        if (cand < 16) continue;
        let dot = 0, n1 = 1e-12, n2 = 1e-12;
        for (let i = 0; i < len; i += 2) {
          const y = pcm[s0 + i];
          const xm = sampleCubic(pcm, s0 + i - cand);
          dot += y * xm; n1 += y * y; n2 += xm * xm;
        }
        const c = dot / Math.sqrt(n1 * n2);
        if (c > bestCorr) { bestCorr = c; bestT0 = cand; }
      }
      T0 = bestT0;
      f0 = sr / T0;

      let s11 = 1e-10, s22 = 1e-10, s12 = 0.0, sy1 = 0.0, sy2 = 0.0;
      const xmArr = new Float64Array(len);
      const xpArr = new Float64Array(len);
      for (let i = 0; i < len; i++) {
        const pos = s0 + i;
        const xm = sampleCubic(pcm, pos - T0);
        const xp = sampleCubic(pcm, pos + T0);
        const y = pcm[pos];
        xmArr[i] = xm; xpArr[i] = xp;
        s11 += xm * xm; s22 += xp * xp; s12 += xm * xp;
        sy1 += y * xm; sy2 += y * xp;
      }
      const det = s11 * s22 - s12 * s12;
      let alpha = 0.5, beta = 0.5;
      if (det > 1e-14) {
        alpha = Math.max(0.0, Math.min(1.25, (sy1 * s22 - sy2 * s12) / det));
        beta  = Math.max(0.0, Math.min(1.25, (s11 * sy2 - s12 * sy1) / det));
      }
      const rmsM = Math.sqrt(s11 / Math.max(1, len));
      const rmsP = Math.sqrt(s22 / Math.max(1, len));
      const shim = Math.abs(rmsP - rmsM) / Math.max(1e-5, 0.5 * (rmsP + rmsM));
      shimmerQ = Math.max(0, Math.min(255, Math.round(Math.min(1.0, shim) * 255.0)));

      if (alpha + beta < 0.25) {
        f0 = 0.0;
        wasVoiced = false;
        for (let i = 0; i < len; i++) aperiodic[s0 + i] = pcm[s0 + i];
      } else {
        for (let i = 0; i < len; i++) {
          const sv = alpha * xmArr[i] + beta * xpArr[i];
          aperiodic[s0 + i] = pcm[s0 + i] - sv;
        }

        const N_CYC = 256;
        const cyc = new Float64Array(N_CYC);
        for (let u = 0; u < N_CYC; u++) {
          const off = (u / N_CYC) * T0;
          if (useHann) {
            // Fold a symmetric four-period Hann window into one period.
            // Keep the original origin modulo T0. Four taps sum to two.
            let y = 0;
            for (let r = -2; r < 2; r++) {
              const weight = 0.5 + 0.5 * Math.cos(0.5 * Math.PI * (u / N_CYC + r));
              y += weight * sampleCubic(pcm, mid + r * T0 + off);
            }
            cyc[u] = y * 0.5;
            continue;
          }
          const c0 = sampleCubic(pcm, mid - T0 + off);
          const c1 = sampleCubic(pcm, mid + off);
          cyc[u] = 0.5 * (c0 + c1);
        }

        const re = Float64Array.from(cyc);
        const im = new Float64Array(N_CYC);
        fftRadix2(re, im, false);
        const maxHarm = Math.min(120, Math.floor(Math.min(0.47 * sr, 10900.0) / f0));
        const hErbs = new Float64Array(maxHarm);
        const hDbs = new Float64Array(maxHarm);
        const hAmps = new Float64Array(maxHarm);
        const hPhases = new Float64Array(maxHarm);

        for (let m = 1; m <= maxHarm; m++) {
          const cRe = (2.0 / N_CYC) * re[m];
          const cIm = (2.0 / N_CYC) * im[m];
          const amp = Math.hypot(cRe, cIm);
          hAmps[m - 1] = amp;
          hErbs[m - 1] = hzToErb(m * f0);
          hDbs[m - 1] = 20.0 * Math.log10(Math.max(1e-6, amp));
          hPhases[m - 1] = Math.atan2(cIm, cRe);
        }

        const erbDb = interpMonotonePoints(hErbs, hDbs, VOICED_ERB_GRID);
        const quantDb = new Float64Array(N_VOICED_ERB);
        for (let b = 0; b < N_VOICED_ERB; b++) {
          voicedErbQ[b] = dbToQ(erbDb[b]);
          quantDb[b] = qToDb(voicedErbQ[b]);
        }

        // Compute causal minimum-phase from quantized ERB envelope (identical to decoder!)
        const mpGrid = computeMinimumPhaseGrid(quantDb, sr);
        const nAlign = Math.min(N_LOW_PHASE, maxHarm);
        const targetRef = new Float64Array(nAlign);
        for (let m = 1; m <= nAlign; m++) {
          const mpVal = evalMinPhaseAt(mpGrid, m * f0, sr);
          // Match previous frame's smooth glottal offset if voiced, else causal minimum-phase + Rosenberg tilt
          targetRef[m - 1] = mpVal + (wasVoiced ? smoothRelPh[m - 1] : -0.5 * Math.PI);
        }

        // Optimal multi-harmonic time-origin epoch Phi0 in [-pi, pi) maximizing sum_{m=1..nAlign} A_m cos(theta_m - m*Phi0 - targetRef_m)!
        let bestPhi0 = 0.0, bestScore = -1e18;
        const K_GRID = 36;
        for (let g = 0; g < K_GRID; g++) {
          const cand = -Math.PI + (2.0 * Math.PI * g) / K_GRID;
          let sc = 0.0;
          for (let m = 1; m <= nAlign; m++) {
            sc += hAmps[m - 1] * Math.cos(hPhases[m - 1] - m * cand - targetRef[m - 1]);
          }
          if (sc > bestScore) { bestScore = sc; bestPhi0 = cand; }
        }
        // 3 steps of Newton-Raphson polish on Phi0
        for (let it = 0; it < 3; it++) {
          let d1 = 0.0, d2 = 0.0;
          for (let m = 1; m <= nAlign; m++) {
            const arg = hPhases[m - 1] - m * bestPhi0 - targetRef[m - 1];
            const w = hAmps[m - 1] * m;
            d1 += w * Math.sin(arg);
            d2 -= w * m * Math.cos(arg);
          }
          if (d2 < -1e-9) bestPhi0 = wrapPi(bestPhi0 - Math.max(-0.25, Math.min(0.25, d1 / d2)));
        }

        // Extract glottal phase residual over minimum-phase & gently smooth across voiced frames!
        for (let m = 1; m <= N_LOW_PHASE; m++) {
          let rawDelta = -0.5 * Math.PI;
          if (m <= maxHarm) {
            const mpVal = evalMinPhaseAt(mpGrid, m * f0, sr);
            rawDelta = wrapPi(hPhases[m - 1] - m * bestPhi0 - mpVal);
          }
          if (!wasVoiced) {
            smoothRelPh[m - 1] = rawDelta;
          } else {
            const diff = wrapPi(rawDelta - smoothRelPh[m - 1]);
            // Cap max 10ms step to +-0.35 rad (+-5.5 Hz max harmonic drift) with 0.28 IIR tracking
            const step = Math.max(-0.35, Math.min(0.35, 0.28 * diff));
            smoothRelPh[m - 1] = wrapPi(smoothRelPh[m - 1] + step);
          }
          const q = Math.round(((smoothRelPh[m - 1] + Math.PI) / (2.0 * Math.PI)) * 256.0) & 255;
          lowPhaseQ[m - 1] = q;
        }
        wasVoiced = true;
      }
    } else {
      wasVoiced = false;
      for (let i = 0; i < len; i++) aperiodic[s0 + i] = pcm[s0 + i];
    }

    frames.push({ f0, attackTiltQ, shimmerQ, voicedErbQ, lowPhaseQ, airErbQ: new Uint8Array(N_AIR_ERB) });
  }

  // Zero-bleed 12-band ERB spectral density analysis of aperiodic residual via 512-pt Hann FFT
  const { weights, weightSum } = buildAirSpectralWeights(sr);
  const winLen = Math.min(AIR_FFT_N, hop * 2);
  const hann = new Float64Array(winLen);
  let winPow = 0.0;
  for (let i = 0; i < winLen; i++) {
    hann[i] = 0.5 - 0.5 * Math.cos((2.0 * Math.PI * (i + 0.5)) / winLen);
    winPow += hann[i] * hann[i];
  }
  const normBin = 2.0 / (AIR_FFT_N * Math.max(1e-9, winPow));
  const reA = new Float64Array(AIR_FFT_N);
  const imA = new Float64Array(AIR_FFT_N);
  const halfA = AIR_FFT_N >> 1;

  for (let k = 0; k < nFrames; k++) {
    const center = k * hop + (hop >> 1);
    const start = center - (winLen >> 1);
    reA.fill(0.0); imA.fill(0.0);
    for (let i = 0; i < winLen; i++) {
      const idx = start + i;
      const s = idx >= 0 && idx < aperiodic.length ? aperiodic[idx] : 0.0;
      reA[i] = s * hann[i];
    }
    fftRadix2(reA, imA, false);

    for (let b = 0; b < N_AIR_ERB; b++) {
      const wb = weights[b];
      let acc = 0.0;
      for (let i = 1; i < halfA; i++) {
        if (wb[i] > 0.0) {
          const p = (reA[i] * reA[i] + imA[i] * imA[i]) * normBin;
          acc += wb[i] * p;
        }
      }
      const meanBinPow = acc / Math.max(1e-9, weightSum[b]);
      const db = 10.0 * Math.log10(Math.max(1e-12, meanBinPow));
      frames[k].airErbQ[b] = dbToQ(db);
    }
  }

  const out = new Uint8Array(HEADER_BYTES + nFrames * FRAME_BYTES);
  const dv = new DataView(out.buffer);
  for (let i = 0; i < 4; i++) out[i] = KOE_MAGIC.charCodeAt(i);
  dv.setUint16(4, KOE_VERSION, true);
  dv.setUint32(6, sr, true);
  dv.setUint32(10, pcm.length, true);
  dv.setUint16(14, hop, true);

  let off = HEADER_BYTES;
  for (let k = 0; k < nFrames; k++) {
    const fr = frames[k];
    const f0Int = fr.f0 > 0 ? Math.min(65535, Math.round(fr.f0 * 32.0)) : 0;
    dv.setUint16(off, f0Int, true); off += 2;
    out[off++] = fr.attackTiltQ;
    out[off++] = fr.shimmerQ;
    out.set(fr.voicedErbQ, off); off += N_VOICED_ERB;
    out.set(fr.lowPhaseQ, off); off += N_LOW_PHASE;
    out.set(fr.airErbQ, off); off += N_AIR_ERB;
  }
  return out;
}

/**
 * Parse .koe binary buffer into structured frames + metadata
 */
/** Upper bound on samples rendered from one .koe (30 min at 192 kHz); guards against corrupt headers. */
export const MAX_RENDER_SAMPLES = 192000 * 60 * 30;
export const KOE_SR_MIN = 4000;
export const KOE_SR_MAX = 192000;

function validateKoeHeader(version, sr, hop) {
  if (version !== KOE_VERSION) throw new Error(`Unsupported .koe version: ${version} (expected ${KOE_VERSION})`);
  if (!(sr >= KOE_SR_MIN && sr <= KOE_SR_MAX)) throw new Error(`Invalid .koe sampleRate: ${sr}`);
  if (hop < 1) throw new Error(`Invalid .koe hopSamples: ${hop}`);
}

export function parseKoeBytes(koeBytes) {
  const u8 = koeBytes instanceof Uint8Array ? koeBytes : new Uint8Array(koeBytes);
  if (u8.byteLength < HEADER_BYTES) {
    throw new Error(`Truncated .koe: header needs ${HEADER_BYTES} bytes, got ${u8.byteLength}`);
  }
  const magic = String.fromCharCode(u8[0], u8[1], u8[2], u8[3]);
  if (magic !== KOE_MAGIC) throw new Error(`Invalid .koe magic: ${magic}`);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const version = dv.getUint16(4, true);
  const sr = dv.getUint32(6, true);
  const totalSamples = dv.getUint32(10, true);
  const hop = dv.getUint16(14, true);
  validateKoeHeader(version, sr, hop);
  const nFrames = Math.floor((u8.byteLength - HEADER_BYTES) / FRAME_BYTES);

  const frames = new Array(nFrames);
  let off = HEADER_BYTES;
  for (let k = 0; k < nFrames; k++) {
    const f0Int = dv.getUint16(off, true); off += 2;
    const f0 = f0Int / 32.0;
    const attackTilt = u8[off++] / 255.0;
    const shimmer = u8[off++] / 255.0;
    const voicedDb = new Float64Array(N_VOICED_ERB);
    for (let b = 0; b < N_VOICED_ERB; b++) voicedDb[b] = qToDb(u8[off++]);
    const lowPhase = new Float64Array(N_LOW_PHASE);
    for (let m = 0; m < N_LOW_PHASE; m++) {
      lowPhase[m] = (u8[off++] / 256.0) * 2.0 * Math.PI - Math.PI;
    }
    const airBinDb = new Float64Array(N_AIR_ERB);
    for (let b = 0; b < N_AIR_ERB; b++) airBinDb[b] = qToDb(u8[off++]);
    frames[k] = { f0, attackTilt, shimmer, voicedDb, lowPhase, airBinDb };
  }
  return { version, sr, totalSamples, hop, nFrames, frames, byteLength: u8.byteLength };
}

/**
 * Render .koe binary -> Float32Array PCM (.wav)
 */
export function renderKoeToWav(koeBytes, options = {}) {
  const parsed = parseKoeBytes(koeBytes);
  const { sr, totalSamples, hop, nFrames, frames } = parsed;
  if (totalSamples > MAX_RENDER_SAMPLES) throw new Error(`Invalid .koe totalSamples: ${totalSamples}`);
  if (nFrames === 0) {
    // Header-only (or frame-less) .koe: nothing to render, return silence of the declared length.
    return { pcm: new Float32Array(totalSamples), sr, meta: parsed };
  }
  const out = new Float32Array(totalSamples);
  const glottalEnv = new Float32Array(totalSamples);
  glottalEnv.fill(1.0);

  const maxPossibleHarm = Math.min(120, Math.floor((0.47 * sr) / 68.0));
  const frameMinPh = new Array(nFrames);
  for (let k = 0; k < nFrames; k++) {
    frameMinPh[k] = frames[k].f0 > 0 ? computeMinimumPhaseGrid(frames[k].voicedDb, sr) : null;
  }

  function evalFrameHarmonicPhase(k, m, f0) {
    const mpGrid = frameMinPh[k];
    const mpVal = mpGrid ? evalMinPhaseAt(mpGrid, m * f0, sr) : 0.0;
    if (m <= N_LOW_PHASE) {
      const delta = frames[k].lowPhase[m - 1];
      if (m <= 6) return wrapPi(mpVal + delta);
      const w = (9 - m) / 3.0; // blend H7..H8 smoothly into pure minimum phase (-pi/2 glottal ref)
      const hiDelta = -0.5 * Math.PI;
      return wrapPi(mpVal + hiDelta + w * wrapPi(delta - hiDelta));
    }
    return wrapPi(mpVal - 0.5 * Math.PI);
  }

  let masterPhi = 0.0;
  let heldF0 = 200.0;
  for (let k = 0; k < nFrames; k++) {
    if (frames[k].f0 > 0) { heldF0 = frames[k].f0; break; }
  }

  const halfHop = 0.5 * hop;
  let prevK0 = -1;
  let maxM = 0;
  const amp0 = new Float64Array(maxPossibleHarm + 1);
  const amp1 = new Float64Array(maxPossibleHarm + 1);
  const ph0 = new Float64Array(maxPossibleHarm + 1);
  const phDiff = new Float64Array(maxPossibleHarm + 1);
  let cycleCount = 0;

  for (let n = 0; n < totalSamples; n++) {
    const pos = (n - halfHop) / hop;
    const k0 = Math.max(0, Math.min(nFrames - 1, Math.floor(pos)));
    const k1 = Math.min(nFrames - 1, k0 + 1);
    const alpha = Math.max(0.0, Math.min(1.0, pos - Math.floor(pos)));

    const fA = frames[k0], fB = frames[k1];
    const vA = fA.f0 > 0 ? 1.0 : 0.0;
    const vB = fB.f0 > 0 ? 1.0 : 0.0;
    const vGate = vA * (1.0 - alpha) + vB * alpha;

    if (vGate <= 0.0) {
      prevK0 = -1;
      continue;
    }

    let curF0 = heldF0;
    if (vA > 0 && vB > 0) {
      curF0 = fA.f0 * (1.0 - alpha) + fB.f0 * alpha;
      heldF0 = curF0;
    } else if (vA > 0) {
      curF0 = fA.f0; heldF0 = curF0;
    } else if (vB > 0) {
      curF0 = fB.f0; heldF0 = curF0;
    }

    if (k0 !== prevK0) {
      prevK0 = k0;
      const refF0A = vA > 0 ? fA.f0 : curF0;
      const refF0B = vB > 0 ? fB.f0 : curF0;
      const nyqLim = Math.min(0.47 * sr, 10900.0);
      maxM = Math.min(maxPossibleHarm, Math.floor(nyqLim / Math.max(68.0, Math.min(refF0A, refF0B))));

      for (let m = 1; m <= maxM; m++) {
        const eA = hzToErb(m * refF0A);
        const eB = hzToErb(m * refF0B);
        const dbA = vA > 0 ? interpLinearGrid(VOICED_ERB_MIN, VOICED_ERB_MAX, fA.voicedDb, eA) : DB_FLOOR;
        const dbB = vB > 0 ? interpLinearGrid(VOICED_ERB_MIN, VOICED_ERB_MAX, fB.voicedDb, eB) : DB_FLOOR;
        amp0[m] = vA > 0 && m * refF0A < nyqLim ? Math.pow(10.0, dbA / 20.0) : 0.0;
        amp1[m] = vB > 0 && m * refF0B < nyqLim ? Math.pow(10.0, dbB / 20.0) : 0.0;

        const pA = vA > 0 ? evalFrameHarmonicPhase(k0, m, refF0A) : evalFrameHarmonicPhase(k1, m, refF0B);
        const pB = vB > 0 ? evalFrameHarmonicPhase(k1, m, refF0B) : pA;
        ph0[m] = pA;
        phDiff[m] = wrapPi(pB - pA);
      }
    }

    masterPhi += (2.0 * Math.PI * curF0) / sr;
    if (masterPhi >= 2.0 * Math.PI) {
      masterPhi -= 2.0 * Math.PI;
      cycleCount++;
    }

    const shim = fA.shimmer * (1.0 - alpha) + fB.shimmer * alpha;
    const cycMod = shim > 0.12 ? 1.0 + 0.18 * (shim - 0.12) * ((cycleCount & 1) ? 1.0 : -1.0) : 1.0;

    // Power-preserving amplitude interpolation (prevents -0.8 dB linear dip between frames!)
    const w0 = 1.0 - alpha;
    const c1 = Math.cos(masterPhi), s1 = Math.sin(masterPhi);
    glottalEnv[n] = 1.0 + 0.28 * vGate * s1;

    let cm = 1.0, sm = 0.0;
    let sampleSum = 0.0;

    for (let m = 1; m <= maxM; m++) {
      const ncm = cm * c1 - sm * s1;
      const nsm = sm * c1 + cm * s1;
      cm = ncm; sm = nsm;

      const a = Math.sqrt(amp0[m] * amp0[m] * w0 + amp1[m] * amp1[m] * alpha) * (vA && vB ? 1.0 : vGate);
      if (a < 1e-5) continue;
      const psi = ph0[m] + alpha * phDiff[m];
      sampleSum += a * (cm * Math.cos(psi) - sm * Math.sin(psi));
    }
    out[n] = sampleSum * cycMod;
  }

  // Zero-bleed 50%-OLA 12-band ERB breath/frication synthesis
  const olaLen = hop * 2;
  let fftLen = AIR_FFT_N;
  while (fftLen < olaLen) fftLen <<= 1;
  const halfF = fftLen >> 1;
  const hann = new Float64Array(olaLen);
  for (let i = 0; i < olaLen; i++) {
    hann[i] = 0.5 - 0.5 * Math.cos((2.0 * Math.PI * (i + 0.5)) / olaLen);
  }
  const binErbs = new Float64Array(halfF + 1);
  const binValid = new Uint8Array(halfF + 1);
  for (let i = 1; i < halfF; i++) {
    const f = (i * sr) / fftLen;
    binErbs[i] = hzToErb(f);
    binValid[i] = f >= 55.0 && f <= 11500.0 ? 1 : 0;
  }
  // The v1 writer stores mean one-sided power per AIR_FFT_N-point bin
  // (normBin above). If fftLen grows, each output bin is narrower.
  // Preserve the legacy sound by default for scores voiced against it.
  const binWidth = options?.matchAirBins === true ? AIR_FFT_N / fftLen : 1;
  const olaRmsNorm = fftLen * Math.sqrt((0.5 / 0.75) * binWidth);

  const airBuf = new Float32Array(totalSamples);
  const reS = new Float64Array(fftLen);
  const imS = new Float64Array(fftLen);
  let seed = 0x9e3779b9;

  for (let k = 0; k < nFrames; k++) {
    const fr = frames[k];
    reS.fill(0.0); imS.fill(0.0);
    for (let i = 1; i < halfF; i++) {
      if (!binValid[i]) continue;
      const db = interpLinearGrid(AIR_ERB_MIN, AIR_ERB_MAX, fr.airBinDb, binErbs[i]);
      if (db <= DB_FLOOR + 0.5) continue;
      const pBin = Math.pow(10.0, db / 10.0);
      const mag = olaRmsNorm * Math.sqrt(pBin);
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const ang = ((seed >>> 8) / 16777216.0) * 2.0 * Math.PI;
      const c = mag * Math.cos(ang), s = mag * Math.sin(ang);
      reS[i] = c; imS[i] = s;
      reS[fftLen - i] = c; imS[fftLen - i] = -s;
    }
    fftRadix2(reS, imS, true);

    const center = k * hop + (hop >> 1);
    const start = center - hop;
    const tilt = fr.attackTilt;
    const gFront = Math.sqrt(Math.max(0.05, 2.0 * tilt));
    const gBack  = Math.sqrt(Math.max(0.05, 2.0 * (1.0 - tilt)));

    for (let i = 0; i < olaLen; i++) {
      const idx = start + i;
      if (idx >= 0 && idx < totalSamples) {
        const u = Math.max(0.0, Math.min(1.0, (i - 0.5 * hop) / Math.max(1, hop)));
        const gTilt = Math.sqrt(gFront * gFront * (1.0 - u) + gBack * gBack * u);
        airBuf[idx] += reS[i] * hann[i] * gTilt;
      }
    }
  }

  for (let n = 0; n < totalSamples; n++) {
    out[n] += airBuf[n] * glottalEnv[n];
  }

  return { pcm: out, sr, meta: parsed };
}
