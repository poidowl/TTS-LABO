// Shared FS01 playback, extracted from Neon fe2ea74 and AKINA fd63be0.
// No TTS frontend, voicing label, speaker profile or audio input is needed.
import {
  FS01_SR,
  FS01_HOP,
  FS01_WIN,
  FS01_ATOMS,
  FS01_RES_BANDS,
  FS01_HANN,
  FS01_SQRT_HANN,
  FS01_T,
  FS01_RES_BIN_RANGES,
  parseFs01Bytes,
} from "./fs01_codec.mjs";

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}
const TWO_PI = 2 * Math.PI;

// --- Pure-JS 960-point mixed-radix IFFT (15 x 64) for Sparkless FS01 decoding ---
const M15 = 15;
const M64 = 64;
const TW_C = new Float64Array(M15 * M64);
const TW_S = new Float64Array(M15 * M64);
for (let r = 0; r < M15; r++) {
  for (let c = 0; c < M64; c++) {
    const a = (TWO_PI * r * c) / FS01_WIN;
    TW_C[r * M64 + c] = Math.cos(a);
    TW_S[r * M64 + c] = Math.sin(a);
  }
}
const W15_C = new Float64Array(M15 * M15);
const W15_S = new Float64Array(M15 * M15);
for (let p = 0; p < M15; p++) {
  for (let q = 0; q < M15; q++) {
    const a = (TWO_PI * p * q) / M15;
    W15_C[p * M15 + q] = Math.cos(a);
    W15_S[p * M15 + q] = Math.sin(a);
  }
}

function fft64Inv(re, im) {
  const N = 64;
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >> 1;
    const ang = TWO_PI / len;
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
        const nr = uRe * wRe - uIm * wIm;
        uIm = uRe * wIm + uIm * wRe;
        uRe = nr;
      }
    }
  }
  for (let i = 0; i < N; i++) {
    re[i] /= N;
    im[i] /= N;
  }
}

function ifft960(inRe, inIm, outRe, outIm) {
  const midRe = new Float64Array(FS01_WIN);
  const midIm = new Float64Array(FS01_WIN);
  const bufRe = new Float64Array(M64);
  const bufIm = new Float64Array(M64);
  for (let n0 = 0; n0 < M15; n0++) {
    for (let n1 = 0; n1 < M64; n1++) {
      const idx = n1 * M15 + n0;
      bufRe[n1] = inRe[idx];
      bufIm[n1] = inIm[idx];
    }
    fft64Inv(bufRe, bufIm);
    const base = n0 * M64;
    for (let k1 = 0; k1 < M64; k1++) {
      const wr = TW_C[base + k1];
      const wi = TW_S[base + k1];
      midRe[base + k1] = bufRe[k1] * wr - bufIm[k1] * wi;
      midIm[base + k1] = bufRe[k1] * wi + bufIm[k1] * wr;
    }
  }
  const scale = 1.0 / M15;
  for (let k1 = 0; k1 < M64; k1++) {
    for (let k0 = 0; k0 < M15; k0++) {
      let sr = 0;
      let si = 0;
      const wBase = k0 * M15;
      for (let n0 = 0; n0 < M15; n0++) {
        const mr = midRe[n0 * M64 + k1];
        const mi = midIm[n0 * M64 + k1];
        sr += mr * W15_C[wBase + n0] - mi * W15_S[wBase + n0];
        si += mr * W15_S[wBase + n0] + mi * W15_C[wBase + n0];
      }
      const k = k0 * M64 + k1;
      outRe[k] = sr * scale;
      outIm[k] = si * scale;
    }
  }
}

function makeXoshiro(seed = 108) {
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

// Normalize the weighted window energy. The actual waveform energy
// can still change after overlap with the previous or following window.
const PLOSIVE_ATTACK_ENV = new Float64Array(FS01_WIN);
{
  let origE = 0;
  let shapedE = 0;
  for (let n = 0; n < FS01_WIN; n++) {
    let e = 1.0;
    if (n < 360) {
      const u = n / 360;
      e = 0.26 + 0.74 * (0.5 - 0.5 * Math.cos(Math.PI * u));
    }
    PLOSIVE_ATTACK_ENV[n] = e;
    const w2 = FS01_HANN[n]; // FS01_SQRT_HANN[n]^2
    origE += w2;
    shapedE += w2 * e * e;
  }
  const norm = Math.sqrt(origE / Math.max(1e-12, shapedE));
  for (let n = 0; n < FS01_WIN; n++) PLOSIVE_ATTACK_ENV[n] *= norm;
}

// V1 selected the strongest atom in a narrow range, independently per row.
function strongestLowAtom(atoms) {
  let best = null;
  for (const a of atoms) {
    if (a.magQ && a.freqHz >= 85 && a.freqHz <= 380 && (!best || a.mag > best.mag))
      best = a;
  }
  return best;
}

// V2 combines local harmonic evidence and the preceding row's estimate.
function detectFundamentalH1(atoms, prevH1Hz) {
  let bestAtom = null;
  let bestScore = -1;

  for (let k = 0; k < FS01_ATOMS; k++) {
    const c = atoms[k];
    if (c.magQ === 0 || c.freqQ === 0) continue;
    const f = c.freqHz;
    if (f < 70 || f > 650) continue;

    // Harmonic-series support (2f..5f) & subharmonic check (f/2 -> rejects H2 when H1 exists!)
    let harmSupport = 0;
    let hasSubharmonic = false;
    for (let j = 0; j < FS01_ATOMS; j++) {
      if (j === k) continue;
      const o = atoms[j];
      if (o.magQ === 0 || o.freqQ === 0) continue;
      const ratio = o.freqHz / f;
      if (ratio >= 0.46 && ratio <= 0.54 && o.mag > c.mag * 0.22) {
        hasSubharmonic = true;
      } else if (ratio >= 1.92 && ratio <= 2.08) {
        harmSupport += 0.55 * o.mag;
      } else if (ratio >= 2.90 && ratio <= 3.10) {
        harmSupport += 0.35 * o.mag;
      } else if (ratio >= 3.88 && ratio <= 4.12) {
        harmSupport += 0.22 * o.mag;
      } else if (ratio >= 4.86 && ratio <= 5.14) {
        harmSupport += 0.15 * o.mag;
      }
    }

    let score = c.mag + harmSupport;
    if (hasSubharmonic) score *= 0.35;
    if (prevH1Hz > 0) {
      const octDiff = Math.abs(Math.log2(f / prevH1Hz));
      if (octDiff < 0.28) score *= 1.18;
      else if (octDiff > 0.85 && octDiff < 1.15) score *= 0.72; // resist sudden octave jumps
    }

    if (score > bestScore) {
      bestScore = score;
      bestAtom = c;
    }
  }
  return bestAtom;
}

// Playback version belongs to the caller. FS01 itself has no version selector.
// V1 is the default on the AKINA branch to replay the accepted whisper.
// V2 changes H1 selection, residual modulation and unvoiced attacks.
export function decodeFs01Sparkless(buf, options = {}) {
  const {
    residualScale = 0.85,
    glottalDepth = 0.58,
    seed = 108,
    atomsOnly = false,
    version = 1,
    fricativeGuard = true,
    plosiveGuard = true,
    restartAfterRest = false,
    rowLocal = false,
  } = options;

  if (version !== 1 && version !== 2) throw new RangeError("Sparkless version must be 1 or 2");
  const v2 = version === 2;
  const { sampleCount, rowCount, rows } = parseFs01Bytes(buf);
  const y = new Float64Array(rowCount * FS01_HOP + FS01_HOP);
  const norm = new Float64Array(rowCount * FS01_HOP + FS01_HOP);
  let rng = makeXoshiro(seed);
  let inPhrase = false;

  const specRe = new Float64Array(FS01_WIN);
  const specIm = new Float64Array(FS01_WIN);
  const resRe = new Float64Array(FS01_WIN);
  const resIm = new Float64Array(FS01_WIN);
  const toneBuf = new Float64Array(FS01_WIN);

  let prevH1Hz = 0;
  let prevDepth = 0;
  let prevResRms = 0;

  for (let i = 0; i < rowCount; i++) {
    const row = rows[i];

    // Row-local seeding applies to carrier rows. A fully empty row
    // also isolates the next phrase if restartAfterRest is enabled.
    if (rowLocal && row.atoms.some((a) => a.freqQ)) {
      let h = (2166136261 ^ seed) >>> 0;
      for (const atom of row.atoms) {
        h = Math.imul(h ^ atom.freqQ, 16777619);
        h = Math.imul(h ^ atom.phQ, 16777619);
      }
      rng = makeXoshiro(h);
      inPhrase = true;
    } else if (restartAfterRest) {
      if (
        row.atoms.every((a) => !a.magQ || !a.freqQ) &&
        row.resLevels.every((v) => !v)
      ) {
        inPhrase = false;
      } else if (!inPhrase) {
        rng = makeXoshiro(seed);
        for (const bins of FS01_RES_BIN_RANGES) {
          for (let j = 0; j < 4 * bins.length; j++) rng();
        }
        inPhrase = true;
      }
    }

    toneBuf.fill(0);
    let totalAtomPow = 0;

    for (let k = 0; k < FS01_ATOMS; k++) {
      const a = row.atoms[k];
      if (a.magQ === 0 || a.freqQ === 0) continue;
      totalAtomPow += 0.5 * a.mag * a.mag;
      const amp = a.mag;
      const omega = TWO_PI * a.freqHz;
      const step = omega / FS01_SR;
      const cStep = Math.cos(step);
      const sStep = Math.sin(step);
      const phi0 = omega * FS01_T[0] + a.phaseRad;
      let c = Math.cos(phi0);
      let s = Math.sin(phi0);
      for (let n = 0; n < FS01_WIN; n++) {
        toneBuf[n] += amp * c;
        const nc = c * cStep - s * sStep;
        s = s * cStep + c * sStep;
        c = nc;
      }
    }

    const h1Atom = v2 ? detectFundamentalH1(row.atoms, prevH1Hz) : strongestLowAtom(row.atoms);
    const voicedPow = h1Atom ? 0.5 * h1Atom.mag * h1Atom.mag : 0;
    const voicedRatio = voicedPow / Math.max(1e-12, totalAtomPow);
    const isVoicedRow = Boolean(v2 && h1Atom && h1Atom.mag > 0.006 && voicedRatio > 0.06);
    if (isVoicedRow) prevH1Hz = h1Atom.freqHz;
    else prevH1Hz = 0;

    let hasRes = false;
    let curResPow = 0;
    let hiResPow = 0;
    if (!atomsOnly && residualScale > 0) {
      specRe.fill(0);
      specIm.fill(0);
      for (let b = 0; b < FS01_RES_BANDS; b++) {
        const bins = FS01_RES_BIN_RANGES[b];
        const lvl = row.resLevels[b] * residualScale;
        curResPow += lvl * lvl;
        if (b >= 7) hiResPow += lvl * lvl;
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
        ifft960(specRe, specIm, resRe, resIm);

        // Estimate depth for v2 only. V1 has no memory of earlier rows.
        let targetD = 0;
        if (glottalDepth > 0 && isVoicedRow) {
          // Smoothstep over voicedRatio [0.06 .. 0.34].
          const uV = clamp((voicedRatio - 0.06) / 0.28, 0.0, 1.0);
          const smoothV = uV * uV * (3.0 - 2.0 * uV);
          const magW = clamp((h1Atom.mag - 0.006) / 0.012, 0.0, 1.0);
          let fricRelax = 1.0;
          if (fricativeGuard && totalAtomPow > 1e-10) {
            // A large upper-band share relaxes the modulation.
            const hiFricRatio = hiResPow / totalAtomPow;
            if (hiFricRatio > 0.05) {
              fricRelax = 1.0 / (1.0 + (hiFricRatio - 0.05) / 0.14);
            }
          }
          targetD = glottalDepth * smoothV * magW * fricRelax;
        }
        prevDepth = isVoicedRow ? 0.76 * targetD + 0.24 * prevDepth : 0;
        const d = v2 ? prevDepth :
          glottalDepth > 0 && h1Atom && h1Atom.mag > 0.008 && voicedRatio > 0.12
            ? glottalDepth * Math.min(1, (voicedRatio - 0.12) / 0.25)
            : 0;

        if (d > (v2 ? 1e-4 : 0) && h1Atom) {
          // Exact unit-RMS normalization for env(theta) = (1 - d) + d * (0.5 + 0.5*cos(theta))^2
          const rmsInv = 1.0 / Math.sqrt((1 - d) * (1 - d) + 0.75 * (1 - d) * d + (35 / 128) * d * d);
          const omega = TWO_PI * h1Atom.freqHz;
          const step = omega / FS01_SR;
          const cStep = Math.cos(step);
          const sStep = Math.sin(step);
          const phi0 = omega * FS01_T[0] + h1Atom.phaseRad;
          let c = Math.cos(phi0);
          let s = Math.sin(phi0);
          for (let n = 0; n < FS01_WIN; n++) {
            const u = 0.5 + 0.5 * c;
            resRe[n] *= ((1 - d) + d * u * u) * rmsInv;
            const nc = c * cStep - s * sStep;
            s = s * cStep + c * sStep;
            c = nc;
          }
        } else if (v2 && plosiveGuard) {
          // Shape the attack of an abrupt residual burst after a quiet row.
          const curResRms = Math.sqrt(curResPow);
          if (prevResRms < 0.0025 && curResRms > 0.008 && curResRms > prevResRms * 5.0) {
            for (let n = 0; n < FS01_WIN; n++) {
              resRe[n] *= PLOSIVE_ATTACK_ENV[n];
            }
          }
        }
      } else {
        prevDepth = 0;
      }
    } else {
      prevDepth = 0;
    }
    prevResRms = Math.sqrt(curResPow);

    const base = i * FS01_HOP;
    for (let n = 0; n < FS01_WIN; n++) {
      y[base + n] += toneBuf[n] * FS01_HANN[n] + (hasRes ? resRe[n] * FS01_SQRT_HANN[n] : 0);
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
