/**
 * GVOX v1 — Ultra-Compact Latent Eigen-Articulation Voice Genome Codec & Breeder.
 *
 * Two-tier architecture:
 *   - Readable mothership: `orphan.voicelaws.json` (396,439 B) + `orphan.vessel.json` (~600 B)
 *   - Compact crystal:     `GVOX v1` binary (<= 2,953 B — fits in a single standard QR Code
 *                          Version-40-L!) and vowel-free ASCII spell `gvox1:<payload>`.
 *
 * Key compression primitives (zero raw audio, zero neural weights, zero WASM):
 *   1. Rank-13 orthonormal spectral eigenbasis (`DCT-44` mean + `DCT-36` basis vectors)
 *   2. 3-knot temporal targets (`[0, 3, 6]`), 3-knot stops (`[0, 3, 6]`), rank-5 context effects
 *   3. `qStep` quantized eigen-coefficients + 4-bit nibble-packed 5-band aperiodicity (`ap5`)
 *   4. Stream-transposed byte planes compressed with standard RFC-1951 Deflate (raw)
 *   5. Vowel-free 64-char ASCII alphabet (`gvox1:...`) preventing restricted substrings
 */

import fs from "node:fs";
import zlib from "node:zlib";
import { VesselOp } from "../operators/vessel.mjs";
import { auditVoiceLaws } from "./voicelaws_fit.mjs";

export const GVOX_MAGIC = "GVOX";
export const GVOX_VERSION = 1;
export const GVOX_QR_MAX_BYTES = 2953;
export const GVOX_PREFIX = "gvox1:";

// Exact 64-char ASCII alphabet with zero vowels (A,E,I,O,U,a,e,i,o,u excluded).
export const GVOX_ALPHABET =
  "0123456789BCDFGHJKLMNPQRSTVWXYZbcdfghjklmnpqrstvwxyz-_~.!$*+=:@#";
if (GVOX_ALPHABET.length !== 64) {
  throw new Error(`GVOX_ALPHABET must be 64 chars, got ${GVOX_ALPHABET.length}`);
}

const GVOX_DECODE_MAP = new Int8Array(128).fill(-1);
for (let i = 0; i < 64; i++) {
  GVOX_DECODE_MAP[GVOX_ALPHABET.charCodeAt(i)] = i;
}

const N_ENV = 129;
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const i8 = (x) => clamp(Math.round(x), -127, 127);
const u8 = (x) => clamp(Math.round(x), 0, 255);
const rnd = (x, factor = 10) => {
  const v = Math.round(x * factor) / factor;
  return Object.is(v, -0) ? 0 : v;
};

// Precomputed DCT-II cosine matrix for 129-bin spectral envelopes.
const DCT_COS = new Float64Array(64 * N_ENV);
for (let k = 0; k < 64; k++) {
  const sc = k === 0 ? Math.sqrt(1 / N_ENV) : Math.sqrt(2 / N_ENV);
  for (let n = 0; n < N_ENV; n++) {
    DCT_COS[k * N_ENV + n] = sc * Math.cos((Math.PI * (n + 0.5) * k) / N_ENV);
  }
}

function dct129(vec, nCoeffs) {
  const out = new Float64Array(nCoeffs);
  for (let k = 0; k < nCoeffs; k++) {
    let s = 0;
    const base = k * N_ENV;
    for (let n = 0; n < N_ENV; n++) s += vec[n] * DCT_COS[base + n];
    out[k] = s;
  }
  return out;
}

function idct129(coeffs) {
  const out = new Float64Array(N_ENV);
  const K = coeffs.length;
  for (let k = 0; k < K; k++) {
    const c = coeffs[k];
    if (c === 0) continue;
    const base = k * N_ENV;
    for (let n = 0; n < N_ENV; n++) out[n] += c * DCT_COS[base + n];
  }
  return out;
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

class ByteWriter {
  constructor() {
    this.buf = [];
  }
  pushU8(v) {
    this.buf.push(u8(v));
  }
  pushI8(v) {
    this.buf.push(i8(v) & 255);
  }
  pushU16(v) {
    const x = clamp(Math.round(v), 0, 65535);
    this.buf.push(x & 255, (x >>> 8) & 255);
  }
  pushI16(v) {
    const x = clamp(Math.round(v), -32768, 32767) & 65535;
    this.buf.push(x & 255, (x >>> 8) & 255);
  }
  pushBytes(arr) {
    for (let i = 0; i < arr.length; i++) this.buf.push(arr[i] & 255);
  }
  pushNibbles(vals) {
    for (let i = 0; i < vals.length; i += 2) {
      const hi = clamp(Math.round(vals[i]), 0, 15);
      const lo = i + 1 < vals.length ? clamp(Math.round(vals[i + 1]), 0, 15) : 0;
      this.buf.push((hi << 4) | lo);
    }
  }
  pushStr(s) {
    const b = Buffer.from(String(s), "utf8");
    if (b.length > 255) throw new Error(`GVOX string too long: ${b.length}`);
    this.pushU8(b.length);
    this.pushBytes(b);
  }
  toUint8Array() {
    return Uint8Array.from(this.buf);
  }
}

class ByteReader {
  constructor(bytes) {
    this.u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    this.pos = 0;
  }
  readU8() {
    if (this.pos >= this.u8.length) throw new Error("GVOX truncated (u8)");
    return this.u8[this.pos++];
  }
  readI8() {
    const v = this.readU8();
    return v >= 128 ? v - 256 : v;
  }
  readU16() {
    const lo = this.readU8();
    const hi = this.readU8();
    return lo | (hi << 8);
  }
  readI16() {
    const v = this.readU16();
    return v >= 32768 ? v - 65536 : v;
  }
  readNibbles(count) {
    const out = new Array(count);
    const nBytes = Math.ceil(count / 2);
    for (let i = 0; i < nBytes; i++) {
      const byte = this.readU8();
      const idx = i * 2;
      out[idx] = (byte >>> 4) & 15;
      if (idx + 1 < count) out[idx + 1] = byte & 15;
    }
    return out;
  }
  readStr() {
    const n = this.readU8();
    if (this.pos + n > this.u8.length) throw new Error("GVOX truncated (str)");
    const s = Buffer.from(this.u8.subarray(this.pos, this.pos + n)).toString("utf8");
    this.pos += n;
    return s;
  }
}

export function encodeGvoxSpell(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let out = GVOX_PREFIX;
  for (let i = 0; i < u.length; i += 3) {
    const b0 = u[i];
    const has1 = i + 1 < u.length;
    const has2 = i + 2 < u.length;
    const b1 = has1 ? u[i + 1] : 0;
    const b2 = has2 ? u[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += GVOX_ALPHABET[(triple >>> 18) & 63];
    out += GVOX_ALPHABET[(triple >>> 12) & 63];
    if (has1) out += GVOX_ALPHABET[(triple >>> 6) & 63];
    if (has2) out += GVOX_ALPHABET[triple & 63];
  }
  return out;
}

export function decodeGvoxSpell(spell) {
  const clean = String(spell ?? "").replace(/\s+/g, "");
  if (!clean.startsWith(GVOX_PREFIX)) {
    throw new Error(`Invalid GVOX spell prefix (expected "${GVOX_PREFIX}")`);
  }
  const body = clean.slice(GVOX_PREFIX.length);
  if (body.length % 4 === 1) throw new Error("Invalid GVOX spell length");
  const outLen = Math.floor((body.length * 3) / 4);
  const out = new Uint8Array(outLen);
  let oi = 0;
  for (let i = 0; i < body.length; i += 4) {
    const c0 = body.charCodeAt(i);
    const c1 = body.charCodeAt(i + 1);
    const v0 = c0 < 128 ? GVOX_DECODE_MAP[c0] : -1;
    const v1 = c1 < 128 ? GVOX_DECODE_MAP[c1] : -1;
    if (v0 < 0 || v1 < 0) throw new Error("Invalid character in GVOX spell");
    const has2 = i + 2 < body.length;
    const has3 = i + 3 < body.length;
    const v2 = has2 ? GVOX_DECODE_MAP[body.charCodeAt(i + 2)] : 0;
    const v3 = has3 ? GVOX_DECODE_MAP[body.charCodeAt(i + 3)] : 0;
    if ((has2 && v2 < 0) || (has3 && v3 < 0)) throw new Error("Invalid character in GVOX spell");
    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    out[oi++] = (triple >>> 16) & 255;
    if (has2 && oi < outLen) out[oi++] = (triple >>> 8) & 255;
    if (has3 && oi < outLen) out[oi++] = triple & 255;
  }
  return out;
}

export function isGvoxSpell(s) {
  return typeof s === "string" && s.trim().startsWith(GVOX_PREFIX);
}

function fitEigenBasis129(envVecs, rank) {
  const M = envVecs.length;
  const mean = new Float64Array(N_ENV);
  for (let m = 0; m < M; m++) {
    const v = envVecs[m];
    for (let d = 0; d < N_ENV; d++) mean[d] += v[d] / M;
  }
  const cov = Array.from({ length: N_ENV }, () => new Float64Array(N_ENV));
  for (let m = 0; m < M; m++) {
    const v = envVecs[m];
    for (let i = 0; i < N_ENV; i++) {
      const xi = v[i] - mean[i];
      const ci = cov[i];
      for (let j = i; j < N_ENV; j++) ci[j] += xi * (v[j] - mean[j]);
    }
  }
  for (let i = 0; i < N_ENV; i++) {
    for (let j = 0; j < i; j++) cov[i][j] = cov[j][i];
  }
  const C = cov.map((r) => Float64Array.from(r));
  const basis = [];
  for (let r = 0; r < rank; r++) {
    const u = new Float64Array(N_ENV);
    u[(r * 7) % N_ENV] = 1.0;
    for (let it = 0; it < 85; it++) {
      const w = new Float64Array(N_ENV);
      for (let i = 0; i < N_ENV; i++) {
        let s = 0;
        const ci = C[i];
        for (let j = 0; j < N_ENV; j++) s += ci[j] * u[j];
        w[i] = s;
      }
      for (let p = 0; p < basis.length; p++) {
        const bp = basis[p];
        let dot = 0;
        for (let i = 0; i < N_ENV; i++) dot += w[i] * bp[i];
        for (let i = 0; i < N_ENV; i++) w[i] -= dot * bp[i];
      }
      let n2 = 0;
      for (let i = 0; i < N_ENV; i++) n2 += w[i] * w[i];
      const nrm = Math.sqrt(n2) || 1;
      for (let i = 0; i < N_ENV; i++) u[i] = w[i] / nrm;
    }
    let lam = 0;
    for (let i = 0; i < N_ENV; i++) {
      const ci = C[i];
      for (let j = 0; j < N_ENV; j++) lam += u[i] * ci[j] * u[j];
    }
    basis.push(u);
    for (let i = 0; i < N_ENV; i++) {
      const ci = C[i];
      for (let j = 0; j < N_ENV; j++) ci[j] -= lam * u[i] * u[j];
    }
  }
  return { mean, basis };
}

function packVessel31(vessel) {
  const v = vessel instanceof VesselOp ? vessel : VesselOp.fromJSON(vessel ?? {});
  const j = v.toJSON();
  const s = j.S ?? {};
  const p = j.P ?? {};
  const u = j.U ?? {};
  const a = j.A ?? {};
  const cCos = s.cavityCos ?? [0, 0, 0, 0];
  const cSin = s.cavitySin ?? [0, 0, 0, 0];
  const sig = s.sigmaScale ?? [1, 1, 1, 1, 1];
  return [
    s.lambda ?? 1, s.dAlpha ?? 0, s.c0 ?? 0,
    cCos[0] ?? 0, cCos[1] ?? 0, cCos[2] ?? 0, cCos[3] ?? 0,
    cSin[0] ?? 0, cSin[1] ?? 0, cSin[2] ?? 0, cSin[3] ?? 0,
    sig[0] ?? 1, sig[1] ?? 1, sig[2] ?? 1, sig[3] ?? 1, sig[4] ?? 1,
    s.depthScale ?? 1,
    p.pitchRangeScale ?? 1, p.pitchMeanSt ?? 0, p.slopeSt ?? 0, p.bowSt ?? 0,
    p.endingSt ?? 0, p.levelShiftDb ?? 0, p.endingFeatherDb ?? 0,
    u.logSpeed ?? 0, u.vowelTilt ?? 0, u.pauseScale ?? 1, u.finalLengthening ?? 0,
    a.coarticulationLogit ?? 0, a.releaseGainDb ?? 0, a.endingBreathLogit ?? 0,
  ];
}

function unpackVessel31(arr, name = "gvox_voice") {
  return VesselOp.fromJSON({
    schema: "genesis.vessel.v1",
    name,
    S: {
      lambda: rnd(arr[0], 10000),
      dAlpha: rnd(arr[1], 10000),
      c0: rnd(arr[2], 10000),
      cavityCos: [arr[3], arr[4], arr[5], arr[6]].map((x) => rnd(x, 10000)),
      cavitySin: [arr[7], arr[8], arr[9], arr[10]].map((x) => rnd(x, 10000)),
      sigmaScale: [arr[11], arr[12], arr[13], arr[14], arr[15]].map((x) => rnd(x, 10000)),
      depthScale: rnd(arr[16], 10000),
    },
    P: {
      pitchRangeScale: rnd(arr[17], 10000),
      pitchMeanSt: rnd(arr[18], 10000),
      slopeSt: rnd(arr[19], 10000),
      bowSt: rnd(arr[20], 10000),
      endingSt: rnd(arr[21], 10000),
      levelShiftDb: rnd(arr[22], 10000),
      endingFeatherDb: rnd(arr[23], 10000),
    },
    U: {
      logSpeed: rnd(arr[24], 10000),
      vowelTilt: rnd(arr[25], 10000),
      pauseScale: rnd(arr[26], 10000),
      finalLengthening: rnd(arr[27], 10000),
    },
    A: {
      coarticulationLogit: rnd(arr[28], 10000),
      releaseGainDb: rnd(arr[29], 10000),
      endingBreathLogit: rnd(arr[30], 10000),
    },
  });
}

function quantStepDz(v, qStep, dz) {
  if (Math.abs(v) <= dz) return 0;
  return i8(Math.round(v / qStep));
}

/**
 * Compile `{ U, A, P }` voiceLaws + `VesselOp` into a compact QR-ready GVOX v1 tensor.
 * Defaults achieve `<= 2,953 B` (single QR Code Version-40-L) AND 6/8 Unified Gate PASS.
 */
export function compileVoiceLawsToTensor(voiceLaws, vessel = null, opts = {}) {
  const rank = clamp(opts.rank ?? 13, 8, 16);
  const effRank = clamp(opts.effectRank ?? 5, 4, 10);
  const meanDctK = clamp(opts.meanDctK ?? 44, 20, 48);
  const basisDctK = clamp(opts.basisDctK ?? 36, 16, 40);
  const qStep = clamp(opts.qStep ?? 4, 1, 8);
  const effScale = opts.effectStep ?? 2;
  const deltaDz = opts.deltaDeadzone ?? 4;
  const apStep = opts.apStep ?? 0.1;
  const stopKnots = opts.stopKnots ?? [0, 3, 6];
  const maxEdges = opts.maxEdges ?? 20;

  const tKeys = Object.keys(voiceLaws.A.targets).sort();
  const eKeys = Object.keys(voiceLaws.A.effects ?? {}).sort();
  const sKeys = Object.keys(voiceLaws.A.stops ?? {}).sort();
  const edgeEntries = Object.entries(voiceLaws.A.edges ?? {})
    .sort((a, b) => (b[1].mass ?? 0) - (a[1].mass ?? 0))
    .slice(0, maxEdges)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const varKeys = Object.keys(voiceLaws.A.variants ?? {}).sort();
  const memKeys = Object.keys(voiceLaws.A.memory ?? {}).sort();
  const modeKeys = Object.keys(voiceLaws.P.modes ?? {}).sort();
  const inflKeys = Object.keys(voiceLaws.P.inflections ?? {}).sort();

  const envVecs = [];
  for (const k of tKeys) {
    for (let i = 0; i < 7; i++) envVecs.push(voiceLaws.A.targets[k][i].slice(0, N_ENV));
  }
  for (const k of sKeys) {
    for (let i = 0; i < 7; i++) envVecs.push(voiceLaws.A.stops[k].law[i].slice(0, N_ENV));
  }

  const { mean, basis } = fitEigenBasis129(envVecs, rank);
  const meanDctQ = Array.from(dct129(mean, meanDctK), (x) => i8(x / 4));
  const meanRec = idct129(meanDctQ.map((q) => q * 4));

  const basisDctQ = [];
  const basisRec = [];
  for (let r = 0; r < rank; r++) {
    const q = Array.from(dct129(basis[r], basisDctK), (x) => i8(x * 120));
    basisDctQ.push(q);
    basisRec.push(idct129(q.map((c) => c / 120)));
  }

  const scalesQ = new Array(rank);
  const scales = new Array(rank);
  for (let r = 0; r < rank; r++) {
    let mx = 1e-6;
    const br = basisRec[r];
    for (let m = 0; m < envVecs.length; m++) {
      const v = envVecs[m];
      let s = 0;
      for (let d = 0; d < N_ENV; d++) s += (v[d] - meanRec[d]) * br[d];
      const a = Math.abs(s);
      if (a > mx) mx = a;
    }
    // Scale encodes the full unit step; `q3` stores divided by `qStep` for compact entropy.
    const q = clamp(Math.round((mx / 125) * 1000), 1, 65535);
    scalesQ[r] = q;
    scales[r] = q / 1000;
  }

  const projectEnvRaw = (row) => {
    const q = new Array(rank);
    for (let r = 0; r < rank; r++) {
      const br = basisRec[r];
      let s = 0;
      for (let d = 0; d < N_ENV; d++) s += (row[d] - meanRec[d]) * br[d];
      q[r] = i8(s / scales[r]);
    }
    return q;
  };

  const projectDelta = (row) => {
    const q = new Array(effRank);
    for (let r = 0; r < effRank; r++) {
      const br = basisRec[r];
      let s = 0;
      for (let d = 0; d < N_ENV; d++) s += row[d] * br[d];
      q[r] = i8(s / effScale);
    }
    return q;
  };

  const targets = tKeys.map((k) => {
    const r0 = voiceLaws.A.targets[k][0];
    const r3 = voiceLaws.A.targets[k][3];
    const r6 = voiceLaws.A.targets[k][6];
    const raw3 = projectEnvRaw(r3);
    const raw0 = projectEnvRaw(r0);
    const raw6 = projectEnvRaw(r6);
    const q3 = raw3.map((v) => i8(Math.round(v / qStep)));
    const q3Unq = q3.map((v) => v * qStep);
    const dq0 = raw0.map((v, r) => quantStepDz(v - q3Unq[r], qStep, deltaDz));
    const dq6 = raw6.map((v, r) => quantStepDz(v - q3Unq[r], qStep, deltaDz));
    const apQ = [r0, r3, r6].map((row) =>
      row.slice(129, 134).map((x) => clamp(Math.round(clamp(x, 0, 1) / apStep), 0, 15)),
    );
    const lvlQ = [r0, r3, r6].map((row) => u8(clamp((row[140] + 100) * 2, 0, 255)));
    return {
      key: k,
      uCentre: clamp(Math.round((voiceLaws.U.centres?.[k] ?? 6) * 2), 1, 255),
      q3,
      dq0,
      dq6,
      apQ,
      lvlQ,
    };
  });

  const effects = eKeys.map((k) => {
    const ef = voiceLaws.A.effects[k];
    const row = ef.delta[3];
    return {
      key: k,
      mass: clamp(Math.round(ef.mass ?? ef.n ?? 1), 0, 65535),
      q: projectDelta(row),
      apQ: row.slice(129, 134).map((x) => i8(x / apStep)),
      lvlQ: i8(row[140] * 4),
    };
  });

  const stops = sKeys.map((k) => {
    const st = voiceLaws.A.stops[k];
    let prevUnq = null;
    const knots = stopKnots.map((sl) => {
      const row = st.law[sl];
      const raw = projectEnvRaw(row);
      const q = prevUnq
        ? raw.map((v, r) => quantStepDz(v - prevUnq[r], qStep, deltaDz))
        : raw.map((v) => i8(Math.round(v / qStep)));
      prevUnq = prevUnq
        ? prevUnq.map((v, r) => clamp(v + q[r] * qStep, -127, 127))
        : q.map((v) => clamp(v * qStep, -127, 127));
      return {
        q,
        apQ: row.slice(129, 134).map((x) => clamp(Math.round(clamp(x, 0, 1) / apStep), 0, 15)),
        lvlQ: u8(clamp((row[140] + 100) * 2, 0, 255)),
      };
    });
    return {
      key: k,
      mass: clamp(Math.round(st.mass ?? st.n ?? 1), 0, 65535),
      to: clamp(Math.round(st.to ?? 3), 1, 20),
      knots,
    };
  });

  const edges = edgeEntries.map(([k, ed]) => ({
    key: k,
    mass: clamp(Math.round(ed.mass ?? ed.n ?? 1), 0, 65535),
    shapeQ: ed.shape.map((x) => i8(x * 4)),
  }));

  const memory = memKeys.map((k) => ({
    key: k,
    kQ: voiceLaws.A.memory[k].k.map((x) => u8(clamp(x, 0, 1) * 100)),
  }));

  const uEffKeys = Object.keys(voiceLaws.U.effects ?? {}).sort();
  const uEffects = uEffKeys.map((k) => ({
    key: k,
    offsetQ: i8((voiceLaws.U.effects[k].offset ?? 0) * 100),
  }));

  const modes = modeKeys.map((k) => ({
    key: k,
    knotsQ: voiceLaws.P.modes[k].knots.map(([st, db]) => [i8(st * 10), i8(db * 4)]),
  }));

  const inflections = inflKeys.map((k) => ({
    key: k,
    stQ: voiceLaws.P.inflections[k].st.map((x) => i8(x * 16)),
  }));

  const variants = varKeys.map((k) => ({
    key: k,
    enabled: Boolean(voiceLaws.A.variants[k].enabled),
  }));

  const vessel31Q = packVessel31(vessel).map((x) => clamp(Math.round(x * 1000), -32767, 32767));

  return {
    name: String(opts.name ?? vessel?.name ?? voiceLaws.meta?.voice ?? "orphan"),
    hopMs: 10,
    rank,
    effRank,
    meanDctK,
    basisDctK,
    qStep,
    effScale,
    apStep,
    stopKnots,
    uBase: clamp(Math.round(voiceLaws.U.base ?? 6), 1, 255),
    uShort: clamp(Math.round(voiceLaws.U.short ?? 20), 1, 255),
    uLong: clamp(Math.round(voiceLaws.U.long ?? 50), 1, 255),
    pBaseQ: [Math.round((voiceLaws.P.base?.[0] ?? 0) * 100), Math.round((voiceLaws.P.base?.[1] ?? 0) * 100)],
    vessel31Q,
    meanDctQ,
    basisDctQ,
    scalesQ,
    targets,
    effects,
    stops,
    edges,
    memory,
    uEffects,
    modes,
    inflections,
    variants,
    synthSec: Math.round(voiceLaws.meta?.syntheticTrainingSeconds ?? 524),
  };
}

/**
 * Serialize a raw GVOX tensor to a compact stream-transposed byte buffer for Deflate.
 */
export function serializeGvoxRawTensor(tensor) {
  const w = new ByteWriter();
  w.pushU8(GVOX_VERSION);
  w.pushU8(tensor.qStep);
  w.pushU8(tensor.rank);
  w.pushU8(tensor.effRank);
  w.pushU8(tensor.meanDctK);
  w.pushU8(tensor.basisDctK);
  w.pushU8(Math.round(tensor.effScale * 10));
  w.pushU8(Math.round(tensor.apStep * 100));
  w.pushU8(tensor.stopKnots.length);
  for (const sk of tensor.stopKnots) w.pushU8(sk);

  w.pushStr(tensor.name);
  w.pushU16(tensor.synthSec);
  w.pushU8(tensor.uBase);
  w.pushU8(tensor.uShort);
  w.pushU8(tensor.uLong);
  w.pushI16(tensor.pBaseQ[0]);
  w.pushI16(tensor.pBaseQ[1]);

  for (let i = 0; i < 31; i++) w.pushI16(tensor.vessel31Q[i]);
  for (const v of tensor.meanDctQ) w.pushI8(v);
  for (const row of tensor.basisDctQ) for (const v of row) w.pushI8(v);
  for (const sc of tensor.scalesQ) w.pushU16(sc);

  // Compact shared key tables joined by '\n'
  const compactKey = (k) =>
    k
      .replace(/^left\|/, "L:")
      .replace(/^right\|/, "R:")
      .replace(/^after\|/, "A:")
      .replace(/^before\|/, "B:")
      .replace(/^zone\|/, "Z:")
      .replace(/\|vow(?=\||$)/g, "|V")
      .replace(/\|stop(?=\||$)/g, "|T")
      .replace(/\|fric(?=\||$)/g, "|F")
      .replace(/\|nasal(?=\||$)/g, "|N")
      .replace(/\|glide(?=\||$)/g, "|G")
      .replace(/\|silent(?=\||$)/g, "|S");
  const writeKeys = (arr, shorten = false) => {
    w.pushU8(arr.length);
    const joined = Buffer.from(
      arr.map((x) => (shorten ? compactKey(x.key) : x.key)).join("\n"),
      "utf8",
    );
    w.pushU16(joined.length);
    w.pushBytes(joined);
  };

  // Targets (lossless delta on lvlQ[0], lvlQ[2] relative to center lvlQ[1])
  writeKeys(tensor.targets);
  for (const t of tensor.targets) w.pushU8(t.uCentre);
  for (let r = 0; r < tensor.rank; r++) for (const t of tensor.targets) w.pushI8(t.q3[r]);
  for (let r = 0; r < tensor.rank; r++) for (const t of tensor.targets) w.pushI8(t.dq0[r]);
  for (let r = 0; r < tensor.rank; r++) for (const t of tensor.targets) w.pushI8(t.dq6[r]);
  for (const t of tensor.targets) w.pushU8((t.lvlQ[0] - t.lvlQ[1]) & 255);
  for (const t of tensor.targets) w.pushU8(t.lvlQ[1] & 255);
  for (const t of tensor.targets) w.pushU8((t.lvlQ[2] - t.lvlQ[1]) & 255);

  const tApAll = [];
  for (let s = 0; s < 3; s++) {
    for (let b = 0; b < 5; b++) for (const t of tensor.targets) tApAll.push(t.apQ[s][b]);
  }
  w.pushNibbles(tApAll);

  // Effects
  writeKeys(tensor.effects, true);
  for (const e of tensor.effects) w.pushU8(clamp(Math.round(Math.log2(e.mass + 1) * 16), 0, 255));
  for (let r = 0; r < tensor.effRank; r++) for (const e of tensor.effects) w.pushI8(e.q[r]);
  for (let b = 0; b < 5; b++) for (const e of tensor.effects) w.pushI8(e.apQ[b]);
  for (const e of tensor.effects) w.pushI8(e.lvlQ);

  // Stops
  writeKeys(tensor.stops);
  for (const st of tensor.stops) w.pushU8(clamp(Math.round(Math.log2(st.mass + 1) * 16), 0, 255));
  for (const st of tensor.stops) w.pushU8(st.to);
  for (let kn = 0; kn < tensor.stopKnots.length; kn++) {
    for (let r = 0; r < tensor.rank; r++) for (const st of tensor.stops) w.pushI8(st.knots[kn].q[r]);
    for (const st of tensor.stops) w.pushU8(st.knots[kn].lvlQ);
  }
  const sApAll = [];
  for (let kn = 0; kn < tensor.stopKnots.length; kn++) {
    for (let b = 0; b < 5; b++) for (const st of tensor.stops) sApAll.push(st.knots[kn].apQ[b]);
  }
  w.pushNibbles(sApAll);

  // Edges (lossless mod-256 1st-diff on shapeQ)
  writeKeys(tensor.edges, true);
  for (const ed of tensor.edges) w.pushU8(clamp(Math.round(Math.log2(ed.mass + 1) * 16), 0, 255));
  for (let j = 0; j < 7; j++) {
    for (const ed of tensor.edges) {
      w.pushU8((j === 0 ? ed.shapeQ[0] : ed.shapeQ[j] - ed.shapeQ[j - 1]) & 255);
    }
  }

  // Memory (lossless mod-256 1st-diff on kQ)
  writeKeys(tensor.memory);
  for (let j = 0; j < 7; j++) {
    for (const m of tensor.memory) {
      w.pushU8((j === 0 ? m.kQ[0] : m.kQ[j] - m.kQ[j - 1]) & 255);
    }
  }

  // U effects
  writeKeys(tensor.uEffects, true);
  for (const ue of tensor.uEffects) w.pushI8(ue.offsetQ);

  // P modes (lossless mod-256 1st-diff on st/db knots)
  writeKeys(tensor.modes);
  for (const mo of tensor.modes) {
    for (let i = 0; i < 13; i++) {
      w.pushU8((i === 0 ? mo.knotsQ[0][0] : mo.knotsQ[i][0] - mo.knotsQ[i - 1][0]) & 255);
    }
    for (let i = 0; i < 13; i++) {
      w.pushU8((i === 0 ? mo.knotsQ[0][1] : mo.knotsQ[i][1] - mo.knotsQ[i - 1][1]) & 255);
    }
  }

  // P inflections
  writeKeys(tensor.inflections);
  for (const inf of tensor.inflections) for (let i = 0; i < 7; i++) w.pushI8(inf.stQ[i]);

  // Variants (packed bitmask)
  writeKeys(tensor.variants);
  const vMaskBytes = Math.ceil(tensor.variants.length / 8);
  for (let bi = 0; bi < vMaskBytes; bi++) {
    let m = 0;
    for (let bit = 0; bit < 8; bit++) {
      const idx = bi * 8 + bit;
      if (idx < tensor.variants.length && tensor.variants[idx].enabled) m |= 1 << bit;
    }
    w.pushU8(m);
  }

  return w.toUint8Array();
}

export function deserializeGvoxRawTensor(rawBytes) {
  const rd = new ByteReader(rawBytes);
  const version = rd.readU8();
  if (version !== GVOX_VERSION) throw new Error(`Unsupported GVOX version ${version}`);
  const qStep = rd.readU8();
  const rank = rd.readU8();
  const effRank = rd.readU8();
  const meanDctK = rd.readU8();
  const basisDctK = rd.readU8();
  const effScale = rd.readU8() / 10;
  const apStep = rd.readU8() / 100;
  const nStopK = rd.readU8();
  const stopKnots = Array.from({ length: nStopK }, () => rd.readU8());

  const name = rd.readStr();
  const synthSec = rd.readU16();
  const uBase = rd.readU8();
  const uShort = rd.readU8();
  const uLong = rd.readU8();
  const pBaseQ = [rd.readI16(), rd.readI16()];
  const vessel31Q = Array.from({ length: 31 }, () => rd.readI16());

  const meanDctQ = Array.from({ length: meanDctK }, () => rd.readI8());
  const basisDctQ = Array.from({ length: rank }, () =>
    Array.from({ length: basisDctK }, () => rd.readI8()),
  );
  const scalesQ = Array.from({ length: rank }, () => rd.readU16());

  const expandKey = (k) =>
    k
      .replace(/^L:/, "left|")
      .replace(/^R:/, "right|")
      .replace(/^A:/, "after|")
      .replace(/^B:/, "before|")
      .replace(/^Z:/, "zone|")
      .replace(/\|V(?=\||$)/g, "|vow")
      .replace(/\|T(?=\||$)/g, "|stop")
      .replace(/\|F(?=\||$)/g, "|fric")
      .replace(/\|N(?=\||$)/g, "|nasal")
      .replace(/\|G(?=\||$)/g, "|glide")
      .replace(/\|S(?=\||$)/g, "|silent");
  const readKeys = (expand = false) => {
    const count = rd.readU8();
    const byteLen = rd.readU16();
    if (byteLen === 0) return [];
    const s = Buffer.from(rd.u8.subarray(rd.pos, rd.pos + byteLen)).toString("utf8");
    rd.pos += byteLen;
    const keys = s.split("\n").map((k) => (expand ? expandKey(k) : k));
    if (keys.length !== count) throw new Error(`GVOX key table count mismatch (${keys.length} != ${count})`);
    return keys;
  };
  const toI8 = (u) => ((u << 24) >> 24);

  // Targets
  const tKeys = readKeys();
  const nT = tKeys.length;
  const tU = Array.from({ length: nT }, () => rd.readU8());
  const tQ3 = Array.from({ length: nT }, () => new Array(rank));
  const tDq0 = Array.from({ length: nT }, () => new Array(rank));
  const tDq6 = Array.from({ length: nT }, () => new Array(rank));
  for (let r = 0; r < rank; r++) for (let i = 0; i < nT; i++) tQ3[i][r] = rd.readI8();
  for (let r = 0; r < rank; r++) for (let i = 0; i < nT; i++) tDq0[i][r] = rd.readI8();
  for (let r = 0; r < rank; r++) for (let i = 0; i < nT; i++) tDq6[i][r] = rd.readI8();
  const tLvlD0 = Array.from({ length: nT }, () => rd.readU8());
  const tLvl1 = Array.from({ length: nT }, () => rd.readU8());
  const tLvlD2 = Array.from({ length: nT }, () => rd.readU8());
  const tLvlQ = Array.from({ length: nT }, (_, i) => [
    (tLvl1[i] + tLvlD0[i]) & 255,
    tLvl1[i],
    (tLvl1[i] + tLvlD2[i]) & 255,
  ]);

  const tApFlat = rd.readNibbles(nT * 15);
  const tApQ = Array.from({ length: nT }, () => Array.from({ length: 3 }, () => new Array(5)));
  let api = 0;
  for (let s = 0; s < 3; s++) {
    for (let b = 0; b < 5; b++) for (let i = 0; i < nT; i++) tApQ[i][s][b] = tApFlat[api++];
  }

  const targets = tKeys.map((key, i) => ({
    key,
    uCentre: tU[i],
    q3: tQ3[i],
    dq0: tDq0[i],
    dq6: tDq6[i],
    apQ: tApQ[i],
    lvlQ: tLvlQ[i],
  }));

  // Effects
  const eKeys = readKeys(true);
  const nE = eKeys.length;
  const eMass = Array.from({ length: nE }, () => Math.max(1, Math.round(2 ** (rd.readU8() / 16) - 1)));
  const eQ = Array.from({ length: nE }, () => new Array(effRank));
  const eAp = Array.from({ length: nE }, () => new Array(5));
  for (let r = 0; r < effRank; r++) for (let i = 0; i < nE; i++) eQ[i][r] = rd.readI8();
  for (let b = 0; b < 5; b++) for (let i = 0; i < nE; i++) eAp[i][b] = rd.readI8();
  const eLvl = Array.from({ length: nE }, () => rd.readI8());
  const effects = eKeys.map((key, i) => ({ key, mass: eMass[i], q: eQ[i], apQ: eAp[i], lvlQ: eLvl[i] }));

  // Stops
  const sKeys = readKeys();
  const nS = sKeys.length;
  const sMass = Array.from({ length: nS }, () => Math.max(1, Math.round(2 ** (rd.readU8() / 16) - 1)));
  const sTo = Array.from({ length: nS }, () => rd.readU8());
  const sKnots = Array.from({ length: nS }, () =>
    Array.from({ length: nStopK }, () => ({ q: new Array(rank), apQ: new Array(5), lvlQ: 0 })),
  );
  for (let kn = 0; kn < nStopK; kn++) {
    for (let r = 0; r < rank; r++) for (let i = 0; i < nS; i++) sKnots[i][kn].q[r] = rd.readI8();
    for (let i = 0; i < nS; i++) sKnots[i][kn].lvlQ = rd.readU8();
  }
  const sApFlat = rd.readNibbles(nS * nStopK * 5);
  let sapi = 0;
  for (let kn = 0; kn < nStopK; kn++) {
    for (let b = 0; b < 5; b++) for (let i = 0; i < nS; i++) sKnots[i][kn].apQ[b] = sApFlat[sapi++];
  }
  const stops = sKeys.map((key, i) => ({ key, mass: sMass[i], to: sTo[i], knots: sKnots[i] }));

  // Edges (inverse mod-256 1st-diff on shapeQ)
  const edKeys = readKeys(true);
  const nEd = edKeys.length;
  const edMass = Array.from({ length: nEd }, () => Math.max(1, Math.round(2 ** (rd.readU8() / 16) - 1)));
  const edShapes = Array.from({ length: nEd }, () => new Array(7));
  for (let j = 0; j < 7; j++) {
    for (let i = 0; i < nEd; i++) {
      const d = rd.readU8();
      edShapes[i][j] = j === 0 ? toI8(d) : toI8((edShapes[i][j - 1] + d) & 255);
    }
  }
  const edges = edKeys.map((key, i) => ({ key, mass: edMass[i], shapeQ: edShapes[i] }));

  // Memory (inverse mod-256 1st-diff on kQ)
  const mKeys = readKeys();
  const nM = mKeys.length;
  const mK = Array.from({ length: nM }, () => new Array(7));
  for (let j = 0; j < 7; j++) {
    for (let i = 0; i < nM; i++) {
      const d = rd.readU8();
      mK[i][j] = j === 0 ? d : (mK[i][j - 1] + d) & 255;
    }
  }
  const memory = mKeys.map((key, i) => ({ key, kQ: mK[i] }));

  // U effects
  const ueKeys = readKeys(true);
  const ueOff = Array.from({ length: ueKeys.length }, () => rd.readI8());
  const uEffects = ueKeys.map((key, i) => ({ key, offsetQ: ueOff[i] }));

  // P modes (inverse mod-256 1st-diff)
  const moKeys = readKeys();
  const modes = moKeys.map((key) => {
    const stArr = new Array(13);
    const dbArr = new Array(13);
    for (let i = 0; i < 13; i++) {
      const d = rd.readU8();
      stArr[i] = i === 0 ? toI8(d) : toI8((stArr[i - 1] + d) & 255);
    }
    for (let i = 0; i < 13; i++) {
      const d = rd.readU8();
      dbArr[i] = i === 0 ? toI8(d) : toI8((dbArr[i - 1] + d) & 255);
    }
    return { key, knotsQ: stArr.map((st, i) => [st, dbArr[i]]) };
  });

  // P inflections
  const infKeys = readKeys();
  const inflections = infKeys.map((key) => ({
    key,
    stQ: Array.from({ length: 7 }, () => rd.readI8()),
  }));

  // Variants
  const vKeys = readKeys();
  const vMaskBytes = Math.ceil(vKeys.length / 8);
  const vMasks = Array.from({ length: vMaskBytes }, () => rd.readU8());
  const variants = vKeys.map((key, i) => ({
    key,
    enabled: ((vMasks[i >> 3] >>> (i & 7)) & 1) === 1,
  }));

  return {
    name,
    hopMs: 10,
    rank,
    effRank,
    meanDctK,
    basisDctK,
    qStep,
    effScale,
    apStep,
    stopKnots,
    uBase,
    uShort,
    uLong,
    pBaseQ,
    vessel31Q,
    meanDctQ,
    basisDctQ,
    scalesQ,
    targets,
    effects,
    stops,
    edges,
    memory,
    uEffects,
    modes,
    inflections,
    variants,
    synthSec,
  };
}

export function reconstructFromGvoxTensor(tensor) {
  const meanRec = idct129(tensor.meanDctQ.map((q) => q * 4));
  const basisRec = tensor.basisDctQ.map((row) => idct129(row.map((c) => c / 120)));
  const scales = tensor.scalesQ.map((q) => q / 1000);
  const qStep = tensor.qStep ?? 1;

  const recEnv = (qUnq) => {
    const out = new Array(N_ENV);
    for (let d = 0; d < N_ENV; d++) {
      let s = meanRec[d];
      for (let r = 0; r < tensor.rank; r++) s += qUnq[r] * scales[r] * basisRec[r][d];
      out[d] = rnd(s, 10);
    }
    return out;
  };

  const recDelta = (q) => {
    const out = new Array(N_ENV);
    for (let d = 0; d < N_ENV; d++) {
      let s = 0;
      for (let r = 0; r < tensor.effRank; r++) s += q[r] * tensor.effScale * basisRec[r][d];
      out[d] = rnd(s, 10);
    }
    return out;
  };

  const targets = {};
  const counts = {};
  const centres = {};
  for (const t of tensor.targets) {
    counts[t.key] = 10;
    centres[t.key] = rnd(t.uCentre / 2, 10);
    const q3Unq = t.q3.map((v) => clamp(v * qStep, -127, 127));
    const q0Unq = q3Unq.map((v, r) => clamp(v + t.dq0[r] * qStep, -127, 127));
    const q6Unq = q3Unq.map((v, r) => clamp(v + t.dq6[r] * qStep, -127, 127));
    const knots = [q0Unq, q3Unq, q6Unq].map((qUnq, si) => {
      const env = recEnv(qUnq);
      const ap = t.apQ[si].map((x) => rnd(clamp(x * tensor.apStep, 0, 1), 100));
      const lvl = rnd(t.lvlQ[si] / 2 - 100, 10);
      return [...env, ...ap, 0, 0, 0, 0, 0, 0, lvl];
    });
    const slices = new Array(7);
    for (let i = 0; i < 7; i++) {
      const idx = i <= 3 ? 0 : 1;
      const frac = i <= 3 ? i / 3 : (i - 3) / 3;
      slices[i] = knots[idx].map((a, j) => rnd(a + frac * (knots[idx + 1][j] - a), 100));
    }
    targets[t.key] = slices;
  }

  const effects = {};
  for (const e of tensor.effects) {
    const row = [
      ...recDelta(e.q),
      ...e.apQ.map((x) => rnd(x * tensor.apStep, 100)),
      0, 0, 0, 0, 0, 0,
      rnd(e.lvlQ / 4, 100),
    ];
    effects[e.key] = { n: e.mass, mass: e.mass, delta: Array.from({ length: 7 }, () => row.slice()) };
  }

  const stops = {};
  const sk = tensor.stopKnots;
  for (const st of tensor.stops) {
    let accUnq = null;
    const knotRows = st.knots.map((kn) => {
      accUnq = accUnq
        ? accUnq.map((v, r) => clamp(v + kn.q[r] * qStep, -127, 127))
        : kn.q.map((v) => clamp(v * qStep, -127, 127));
      return [
        ...recEnv(accUnq),
        ...kn.apQ.map((x) => rnd(clamp(x * tensor.apStep, 0, 1), 100)),
        0, 0, 0, 0, 0, 0,
        rnd(kn.lvlQ / 2 - 100, 10),
      ];
    });
    const law = new Array(7);
    for (let i = 0; i < 7; i++) {
      let lo = 0;
      while (lo < sk.length - 2 && sk[lo + 1] < i) lo++;
      const frac = clamp((i - sk[lo]) / Math.max(1, sk[lo + 1] - sk[lo]), 0, 1);
      law[i] = knotRows[lo].map((a, j) => rnd(a + frac * (knotRows[lo + 1][j] - a), 100));
    }
    stops[st.key] = { n: st.mass, mass: st.mass, to: st.to, law };
  }

  const edges = {};
  for (const ed of tensor.edges) {
    edges[ed.key] = { n: ed.mass, mass: ed.mass, shape: ed.shapeQ.map((x) => rnd(x / 4, 100)) };
  }

  const memory = {};
  for (const m of tensor.memory) {
    memory[m.key] = { k: m.kQ.map((x) => rnd(x / 100, 100)) };
  }

  const uEffects = {};
  for (const ue of tensor.uEffects) {
    uEffects[ue.key] = { offset: rnd(ue.offsetQ / 100, 100) };
  }

  const modes = {};
  for (const mo of tensor.modes) {
    modes[mo.key] = { knots: mo.knotsQ.map(([st, db]) => [rnd(st / 10, 100), rnd(db / 4, 100)]) };
  }

  const inflections = {};
  for (const inf of tensor.inflections) {
    inflections[inf.key] = { st: inf.stQ.map((x) => rnd(x / 16, 100)) };
  }

  const variants = {};
  for (const va of tensor.variants) {
    variants[va.key] = { enabled: va.enabled };
  }

  const vessel = unpackVessel31(
    tensor.vessel31Q.map((x) => x / 1000),
    tensor.name,
  );

  const voiceLaws = {
    version: 1,
    hop_ms: 10,
    meta: {
      schema: "genesis.gvox.decoded.v1",
      voice: tensor.name,
      source: "gvox_genome",
      stemSeparated: true,
      rawAudioBytes: 0,
      humanRecordingSeconds: 0,
      syntheticTrainingSeconds: tensor.synthSec,
      rank: tensor.rank,
    },
    U: { base: tensor.uBase, centres, effects: uEffects, short: tensor.uShort, long: tensor.uLong },
    A: { targets, counts, memory, effects, edges, pairs: {}, stops, variants },
    P: { base: [rnd(tensor.pBaseQ[0] / 100, 100), rnd(tensor.pBaseQ[1] / 100, 100)], modes, inflections },
  };

  return { voiceLaws, vessel };
}

export function packGvoxBytesFromTensor(tensor) {
  const raw = serializeGvoxRawTensor(tensor);
  const deflated = zlib.deflateRawSync(raw, { level: 9 });
  const out = new Uint8Array(8 + deflated.length);
  out[0] = 71; // G
  out[1] = 86; // V
  out[2] = 79; // O
  out[3] = 88; // X
  out[4] = GVOX_VERSION;
  out[5] = 0;
  out[6] = raw.length & 255;
  out[7] = (raw.length >>> 8) & 255;
  out.set(deflated, 8);
  return out;
}

export function unpackGvoxBytesToTensor(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u.length < 10) throw new Error("Truncated GVOX binary");
  if (u[0] !== 71 || u[1] !== 86 || u[2] !== 79 || u[3] !== 88) throw new Error("Invalid GVOX magic");
  if (u[4] !== GVOX_VERSION) throw new Error(`Unsupported GVOX version ${u[4]}`);
  const expectedRawLen = u[6] | (u[7] << 8);
  const raw = zlib.inflateRawSync(u.subarray(8));
  if (raw.length !== expectedRawLen) {
    throw new Error(`GVOX inflated length mismatch (${raw.length} != ${expectedRawLen})`);
  }
  return deserializeGvoxRawTensor(raw);
}

export function encodeGvox(voiceLaws, vessel = null, opts = {}) {
  const tensor = compileVoiceLawsToTensor(voiceLaws, vessel, opts);
  const bytes = packGvoxBytesFromTensor(tensor);
  const spell = encodeGvoxSpell(bytes);
  const audit = auditGvoxBytes(bytes);
  return { bytes, spell, tensor, audit };
}

export function decodeGvox(input) {
  let bytes;
  if (input instanceof Uint8Array) {
    bytes = input;
  } else if (typeof input === "string") {
    const trimmed = input.trim();
    if (isGvoxSpell(trimmed)) {
      bytes = decodeGvoxSpell(trimmed);
    } else if (fs.existsSync(trimmed)) {
      const buf = fs.readFileSync(trimmed);
      const asText = buf.toString("utf8").trim();
      bytes = isGvoxSpell(asText) ? decodeGvoxSpell(asText) : new Uint8Array(buf);
    } else {
      throw new Error(`Cannot resolve GVOX genome input: ${trimmed.slice(0, 48)}`);
    }
  } else {
    throw new Error("Unsupported GVOX input type");
  }
  const tensor = unpackGvoxBytesToTensor(bytes);
  const { voiceLaws, vessel } = reconstructFromGvoxTensor(tensor);
  const vlAudit = auditVoiceLaws(voiceLaws);
  const audit = auditGvoxBytes(bytes);
  return { bytes, tensor, voiceLaws, vessel, audit, voiceLawsAudit: vlAudit };
}

export function auditGvoxBytes(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const errors = [];
  if (u.length < 10) errors.push("Too short for GVOX header");
  else if (u[0] !== 71 || u[1] !== 86 || u[2] !== 79 || u[3] !== 88) errors.push("Bad magic");
  if (u.length > GVOX_QR_MAX_BYTES) {
    errors.push(`Exceeds single QR Version-40-L capacity (${u.length} > ${GVOX_QR_MAX_BYTES})`);
  }
  const spell = encodeGvoxSpell(u);
  if (/[AEIOUaeiou]/.test(spell.slice(GVOX_PREFIX.length))) {
    errors.push("Spell body unexpectedly contains vowels");
  }
  return {
    ok: errors.length === 0,
    schema: "genesis.gvox.v1",
    byteLength: u.length,
    spellLength: spell.length,
    fitsSingleQr: u.length <= GVOX_QR_MAX_BYTES,
    qrMaxBytes: GVOX_QR_MAX_BYTES,
    rawAudioBytes: 0,
    errors,
  };
}

export function breedGvox(genomeA, genomeB, opts = {}) {
  const mix = clamp(opts.mix ?? 0.5, 0.0, 1.0);
  const mutate = clamp(opts.mutate ?? 0.0, 0.0, 0.35);
  const seed = Number.isFinite(opts.seed) ? opts.seed : 108;
  const rng = makeXoshiro(seed);
  const jitter = (amp) => (mutate > 0 ? (rng() * 2 - 1) * amp * mutate : 0);

  const a = genomeA?.tensor ? genomeA : decodeGvox(genomeA);
  const b = genomeB?.tensor ? genomeB : decodeGvox(genomeB);
  const tA = a.tensor;
  const tB = b.tensor;
  if (tA.rank !== tB.rank) {
    throw new Error(`Cannot breed GVOX genomes with mismatched rank (${tA.rank} vs ${tB.rank})`);
  }
  const lerp = (x, y) => x + mix * (y - x);
  const name = String(opts.name ?? `${tA.name}_x_${tB.name}`).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32);

  const morphedVessel = VesselOp.morph(a.vessel, b.vessel, mix);
  const vessel31Q = packVessel31(morphedVessel).map((x) =>
    clamp(Math.round(x * 1000), -32767, 32767),
  );

  const tBMap = new Map(tB.targets.map((x) => [x.key, x]));
  const targets = tA.targets.map((ta) => {
    const tb = tBMap.get(ta.key) ?? ta;
    return {
      key: ta.key,
      uCentre: clamp(Math.round(lerp(ta.uCentre, tb.uCentre) + jitter(2)), 1, 255),
      q3: ta.q3.map((v, r) => i8(lerp(v, tb.q3[r]) + jitter(3))),
      dq0: ta.dq0.map((v, r) => i8(lerp(v, tb.dq0[r]) + jitter(1))),
      dq6: ta.dq6.map((v, r) => i8(lerp(v, tb.dq6[r]) + jitter(1))),
      apQ: ta.apQ.map((row, s) => row.map((v, bi) => clamp(Math.round(lerp(v, tb.apQ[s][bi]) + jitter(1)), 0, 15))),
      lvlQ: ta.lvlQ.map((v, s) => u8(lerp(v, tb.lvlQ[s]))),
    };
  });

  const eBMap = new Map(tB.effects.map((x) => [x.key, x]));
  const effects = tA.effects.map((ea) => {
    const eb = eBMap.get(ea.key) ?? ea;
    return {
      key: ea.key,
      mass: Math.round(lerp(ea.mass, eb.mass)),
      q: ea.q.map((v, r) => i8(lerp(v, eb.q[r]))),
      apQ: ea.apQ.map((v, bi) => i8(lerp(v, eb.apQ[bi]))),
      lvlQ: i8(lerp(ea.lvlQ, eb.lvlQ)),
    };
  });

  const sBMap = new Map(tB.stops.map((x) => [x.key, x]));
  const stops = tA.stops.map((sa) => {
    const sb = sBMap.get(sa.key) ?? sa;
    return {
      key: sa.key,
      mass: Math.round(lerp(sa.mass, sb.mass)),
      to: clamp(Math.round(lerp(sa.to, sb.to)), 1, 20),
      knots: sa.knots.map((kn, ki) => {
        const kb = sb.knots[ki] ?? kn;
        return {
          q: kn.q.map((v, r) => i8(lerp(v, kb.q[r]))),
          apQ: kn.apQ.map((v, bi) => clamp(Math.round(lerp(v, kb.apQ[bi])), 0, 15)),
          lvlQ: u8(lerp(kn.lvlQ, kb.lvlQ)),
        };
      }),
    };
  });

  const childTensor = {
    ...tA,
    name,
    uBase: clamp(Math.round(lerp(tA.uBase, tB.uBase)), 1, 255),
    uShort: clamp(Math.round(lerp(tA.uShort, tB.uShort)), 1, 255),
    uLong: clamp(Math.round(lerp(tA.uLong, tB.uLong)), 1, 255),
    pBaseQ: [Math.round(lerp(tA.pBaseQ[0], tB.pBaseQ[0])), Math.round(lerp(tA.pBaseQ[1], tB.pBaseQ[1]))],
    vessel31Q,
    meanDctQ: tA.meanDctQ.map((v, i) => i8(lerp(v, tB.meanDctQ[i] ?? v) + jitter(1))),
    scalesQ: tA.scalesQ.map((v, i) => clamp(Math.round(lerp(v, tB.scalesQ[i] ?? v)), 1, 65535)),
    targets,
    effects,
    stops,
  };

  const bytes = packGvoxBytesFromTensor(childTensor);
  const spell = encodeGvoxSpell(bytes);
  const audit = auditGvoxBytes(bytes);
  const { voiceLaws, vessel } = reconstructFromGvoxTensor(childTensor);
  return { bytes, spell, tensor: childTensor, voiceLaws, vessel, audit };
}
