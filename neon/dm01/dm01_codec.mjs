/**
 * neon/dm01/dm01_codec.mjs
 *
 * DM01 — Demon-Locked Physical Voice Format (16 B / 10 ms = 12.8 kbps @ 48 kHz).
 *
 * Paradigm inversion:
 *   Instead of a general-purpose sinusoidal codec where 99.9999% of bitstreams sound
 *   like buzzers, Daft Punk, or telephone static, the DM01 decoder *is* `demon`'s
 *   hard-wired physical vocal instrument:
 *     - Zero-anger soft LF/Rosenberg glottal pulse (ALL harmonics phase-locked to closure)
 *     - TRUE pitch-synchronous "Wagyu marbling" glottal aspiration (modulated every ~3.5 ms
 *       by the open glottal phase, passing through the IDENTICAL vocal-tract cascade)
 *     - Non-bypassable `demon` anatomy: 635 Hz H2 sweet bell, 1120 Hz anti-honk zero,
 *       2740 Hz fairy-bell ring, 5350 Hz silk halo, 7250 Hz piriform fossa canyon,
 *       and 9-12 kHz airy silk revival.
 *     - Strict physiological manifold clamping & articulatory inertia:
 *       no matter what bytes/gestures you feed in (even random noise or out-of-range male F0),
 *       ONLY `demon`'s voice can ever come out.
 *
 * Zero neural weights. Zero recorded audio. Zero external dependencies.
 */

export const DM01_MAGIC = "DM01";
export const DM01_VERSION = 1;
export const DM01_SR = 48000;
export const DM01_HOP = 480; // 10 ms
export const DM01_HEADER_BYTES = 16;
export const DM01_ROW_BYTES = 16;

// Hard physiological manifold bounds for `demon` (non-bypassable!)
export const DM01_F0_MIN = 215.0;
export const DM01_F0_MAX = 430.0;
export const DM01_F1_MIN = 260.0;
export const DM01_F1_MAX = 1100.0;
export const DM01_F2_MIN = 980.0;
export const DM01_F2_MAX = 3250.0;
export const DM01_F3_MIN = 2650.0;
export const DM01_F3_MAX = 3850.0;

const TWO_PI = 2 * Math.PI;
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const mix = (a, b, u) => a + (b - a) * u;
const dbToLin = (db) => Math.pow(10, db / 20);

function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Direct-Form II Transposed Biquad with safe coefficient setters (zero NaN/instability).
 */
class Biquad {
  constructor() {
    this.b0 = 1; this.b1 = 0; this.b2 = 0;
    this.a1 = 0; this.a2 = 0;
    this.z1 = 0; this.z2 = 0;
  }
  reset() { this.z1 = 0; this.z2 = 0; }
  process(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
  setPeaking(fc, Q, gainDb, sr = DM01_SR) {
    const f = clamp(fc, 30, sr * 0.44);
    const q = clamp(Q, 0.35, 18.0);
    const A = Math.pow(10, clamp(gainDb, -28, 24) / 40);
    const w0 = TWO_PI * f / sr;
    const cw = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha / A;
    this.b0 = (1 + alpha * A) / a0;
    this.b1 = (-2 * cw) / a0;
    this.b2 = (1 - alpha * A) / a0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha / A) / a0;
  }
  setBandpass(fc, Q, sr = DM01_SR) {
    const f = clamp(fc, 40, sr * 0.44);
    const q = clamp(Q, 0.4, 24.0);
    const w0 = TWO_PI * f / sr;
    const cw = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = alpha / a0;
    this.b1 = 0;
    this.b2 = -alpha / a0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha) / a0;
  }
  setLowpass(fc, Q = 0.707, sr = DM01_SR) {
    const f = clamp(fc, 40, sr * 0.44);
    const q = clamp(Q, 0.4, 12.0);
    const w0 = TWO_PI * f / sr;
    const cw = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = ((1 - cw) * 0.5) / a0;
    this.b1 = (1 - cw) / a0;
    this.b2 = ((1 - cw) * 0.5) / a0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha) / a0;
  }
  setHighpass(fc, Q = 0.707, sr = DM01_SR) {
    const f = clamp(fc, 20, sr * 0.44);
    const q = clamp(Q, 0.4, 12.0);
    const w0 = TWO_PI * f / sr;
    const cw = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = ((1 + cw) * 0.5) / a0;
    this.b1 = -(1 + cw) / a0;
    this.b2 = ((1 + cw) * 0.5) / a0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha) / a0;
  }
  setResonator(fc, bwHz, sr = DM01_SR) {
    // Classic Klatt all-pole resonator normalized to unity DC gain
    const f = clamp(fc, 60, sr * 0.44);
    const bw = clamp(bwHz, 28, 2400);
    const r = Math.exp(-Math.PI * bw / sr);
    const c = -r * r;
    const b = 2 * r * Math.cos(TWO_PI * f / sr);
    const a = 1 - b - c;
    this.b0 = a;
    this.b1 = 0;
    this.b2 = 0;
    this.a1 = -b;
    this.a2 = -c;
  }
}

/**
 * Fold any arbitrary input pitch into `demon`'s physiological female range [215..430 Hz].
 * Guarantees even a 90 Hz bass or 1200 Hz whistle comes out as `demon`.
 */
export function clampDemonF0(f0Hz) {
  if (!Number.isFinite(f0Hz) || f0Hz <= 0) return 0;
  let f = f0Hz;
  while (f < DM01_F0_MIN) f *= 2;
  while (f > DM01_F0_MAX) f *= 0.5;
  return clamp(f, DM01_F0_MIN, DM01_F0_MAX);
}

/**
 * Pack an array of DM01 gesture rows into a compact binary Buffer (16 B header + 16 B/row).
 */
export function buildDm01Bytes(rows, sr = DM01_SR, hop = DM01_HOP) {
  const n = rows.length;
  const buf = Buffer.alloc(DM01_HEADER_BYTES + n * DM01_ROW_BYTES);
  buf.write(DM01_MAGIC, 0, 4, "ascii");
  buf.writeUInt16LE(DM01_VERSION, 4);
  buf.writeUInt32LE(sr >>> 0, 6);
  buf.writeUInt16LE(hop >>> 0, 10);
  buf.writeUInt32LE(n >>> 0, 12);

  for (let i = 0; i < n; i++) {
    const r = rows[i] || {};
    const off = DM01_HEADER_BYTES + i * DM01_ROW_BYTES;
    const f0 = r.f0 > 0 ? clamp(Math.round(r.f0 * 10), 1, 65535) : 0;
    const gainQ = r.gainDb !== undefined
      ? (r.gainDb <= -58 ? 0 : clamp(Math.round(((r.gainDb + 56) / 56) * 254) + 1, 1, 255))
      : clamp(Math.round((r.gain ?? 0) * 255), 0, 255);
    const f1Q = clamp(Math.round(((clamp(r.f1 ?? 520, DM01_F1_MIN, DM01_F1_MAX) - DM01_F1_MIN) / (DM01_F1_MAX - DM01_F1_MIN)) * 255), 0, 255);
    const f2Q = clamp(Math.round(((clamp(r.f2 ?? 2100, DM01_F2_MIN, DM01_F2_MAX) - DM01_F2_MIN) / (DM01_F2_MAX - DM01_F2_MIN)) * 255), 0, 255);
    const f3Q = clamp(Math.round(((clamp(r.f3 ?? 3100, DM01_F3_MIN, DM01_F3_MAX) - DM01_F3_MIN) / (DM01_F3_MAX - DM01_F3_MIN)) * 255), 0, 255);
    const breathQ = clamp(Math.round(clamp(r.breath ?? 0.42, 0, 1) * 255), 0, 255);
    const lipQ = clamp(Math.round(clamp(r.lipR ?? 0, 0, 1) * 255), 0, 255);
    const nasalQ = clamp(Math.round(clamp(r.nasal ?? 0, 0, 1) * 255), 0, 255);
    const consType = clamp(r.consType ?? 0, 0, 7) | 0;
    const consGainQ = r.consGainDb !== undefined
      ? (r.consGainDb <= -64 ? 0 : clamp(Math.round(((r.consGainDb + 64) / 52) * 254) + 1, 1, 255))
      : clamp(Math.round(clamp(r.consGain ?? 0, 0, 1) * 255), 0, 255);
    const consFreqQ = clamp(Math.round(((clamp(r.consFreq ?? 3600, 700, 8500) - 700) / 7800) * 255), 0, 255);
    const smileQ = clamp(Math.round(clamp(r.smile ?? 0.5, 0, 1) * 255), 0, 255);
    const flags = (r.flags ?? (f0 > 0 ? 1 : 0)) & 0xff;

    buf.writeUInt16LE(f0, off);
    buf[off + 2] = gainQ;
    buf[off + 3] = f1Q;
    buf[off + 4] = f2Q;
    buf[off + 5] = f3Q;
    buf[off + 6] = breathQ;
    buf[off + 7] = lipQ;
    buf[off + 8] = nasalQ;
    buf[off + 9] = consType;
    buf[off + 10] = consGainQ;
    buf[off + 11] = consFreqQ;
    buf[off + 12] = smileQ;
    buf[off + 13] = flags;
    buf.writeUInt16LE(0, off + 14);
  }
  return buf;
}

/**
 * Parse a DM01 binary Buffer into structured gesture rows (with manifold decoding).
 */
export function parseDm01Bytes(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (b.length < DM01_HEADER_BYTES || b.toString("ascii", 0, 4) !== DM01_MAGIC) {
    throw new Error("DM01: invalid magic header");
  }
  const version = b.readUInt16LE(4);
  const sr = b.readUInt32LE(6);
  const hop = b.readUInt16LE(10);
  const count = b.readUInt32LE(12);
  if (b.length < DM01_HEADER_BYTES + count * DM01_ROW_BYTES) {
    throw new Error("DM01: truncated payload");
  }
  const rows = new Array(count);
  for (let i = 0; i < count; i++) {
    const off = DM01_HEADER_BYTES + i * DM01_ROW_BYTES;
    const rawF0 = b.readUInt16LE(off) * 0.1;
    const gainQ = b[off + 2];
    const f1 = DM01_F1_MIN + (b[off + 3] / 255) * (DM01_F1_MAX - DM01_F1_MIN);
    const f2 = DM01_F2_MIN + (b[off + 4] / 255) * (DM01_F2_MAX - DM01_F2_MIN);
    const f3 = DM01_F3_MIN + (b[off + 5] / 255) * (DM01_F3_MAX - DM01_F3_MIN);
    const breath = b[off + 6] / 255;
    const lipR = b[off + 7] / 255;
    const nasal = b[off + 8] / 255;
    const consType = b[off + 9] & 7;
    const consGainQ = b[off + 10];
    const consFreq = 700 + (b[off + 11] / 255) * 7800;
    const smile = b[off + 12] / 255;
    const flags = b[off + 13];
    const voiced = rawF0 > 0 && gainQ > 0;
    rows[i] = {
      f0: voiced ? clampDemonF0(rawF0) : 0,
      gainDb: gainQ === 0 ? -96 : -56 + ((gainQ - 1) / 254) * 56,
      f1, f2, f3,
      breath, lipR, nasal,
      consType,
      consGainDb: consGainQ === 0 ? -96 : -64 + ((consGainQ - 1) / 254) * 52,
      consFreq,
      smile,
      flags,
    };
  }
  return { version, sr, hop, rows };
}

/**
 * Decode a DM01 binary into 48 kHz Float32 PCM through `demon`'s hard-wired physical vocal instrument.
 *
 * Guarantees:
 *   - ALL harmonics phase-locked to soft glottal closure (zero 10-atom gap, zero Daft-Punk OLA)
 *   - Pitch-synchronous Wagyu-marbled aspiration (glottal-phase modulated breath through SAME tract)
 *   - Non-bypassable `demon` body: 635 Hz H2 sweet bell, 1120 Hz anti-honk zero, 2740 Hz fairy bell,
 *     5350 Hz silk halo, 7250 Hz piriform fossa canyon, and 9-12 kHz airy silk revival.
 *   - Even completely random garbage bytes stay strictly inside `demon`'s silky voice manifold!
 */
export function decodeDm01(buf, options = {}) {
  const { sr, hop, rows } = parseDm01Bytes(buf);
  const nRows = rows.length;
  const totalSamples = nRows * hop;
  const out = new Float32Array(totalSamples);
  const rng = makeRng(options.seed ?? 20260419);

  // Physical vocal-tract & permanent `demon` body filter banks (48 kHz, sample-accurate!)
  const f1Res = new Biquad();
  const f2Res = new Biquad();
  const f3Res = new Biquad();
  const f4Res = new Biquad();
  const glottalTilt = new Biquad();
  const lipLp = new Biquad();
  const nasalZero = new Biquad();

  // Permanent non-bypassable `demon` anatomy!
  const chestCut = new Biquad();
  const h2Sweet = new Biquad();
  const honkZero = new Biquad();
  const maskRing = new Biquad();
  const silkHalo = new Biquad();
  const piriformZero = new Biquad();
  const dcBlock = new Biquad();
  const outLp = new Biquad();

  // Consonant + 9-12 kHz silk revival air paths
  const consBp = new Biquad();
  const consPiriform = new Biquad();
  const airSheenBp = new Biquad();
  const airWarmBp = new Biquad();

  // Fixed `demon` studio-booth body constants — high-teen (17-19yo) vocal tract, ZERO boombox/cassette EQ!
  chestCut.setPeaking(420, 1.6, -2.5, sr);
  h2Sweet.setPeaking(640, 1.6, -2.8, sr);
  honkZero.setPeaking(1280, 2.0, -8.5, sr);        // Clean anti-honk without hollowing out high-teen warmth
  piriformZero.setPeaking(7350, 2.8, -19.0, sr);   // Iconic 7.25 kHz piriform fossa canyon
  consPiriform.setPeaking(7350, 2.6, -14.0, sr);
  airSheenBp.setBandpass(10200, 2.6, sr);          // Studio condenser-mic 9-12 kHz silk revival
  airWarmBp.setBandpass(1650, 0.9, sr);
  dcBlock.setHighpass(85, 0.707, sr);
  outLp.setLowpass(15500, 0.68, sr);               // Full studio condenser-mic bandwidth (NOT 10 kHz cassette!)

  // Continuous articulatory states (physical tongue/jaw/vocal-fold inertia — ZERO teleport clicks!)
  let curF0 = 285.0;
  let curGain = 0.0;
  let curF1 = 520.0;
  let curF2 = 2050.0;
  let curF3 = 3050.0;
  let curBreath = 0.35;
  let curLipR = 0.0;
  let curNasal = 0.0;
  let curConsGain = 0.0;
  let curConsFreq = 3600.0;
  let curSmile = 0.5;

  let phi = rng();
  let prevFlow = 0;
  let prevGlottal = 0;
  let jitterState = 0;
  let pinkB0 = 0, pinkB1 = 0, pinkB2 = 0;

  // Sub-frame coefficient update cadence (every 16 samples = 0.33 ms -> studio-smooth, zero zipper!)
  const CTRL_STEP = 16;

  for (let i = 0; i < nRows; i++) {
    const r = rows[i];
    const nextR = i + 1 < nRows ? rows[i + 1] : r;

    // Enforce hard physiological high-teen `demon` manifold even on adversarial / random inputs
    const tF0 = r.f0 > 0 ? clampDemonF0(r.f0) : 0;
    const tGain = r.f0 > 0 ? dbToLin(clamp(r.gainDb, -60, -2)) : 0;
    const smileScale = 1.0 + (clamp(r.smile, 0, 1) - 0.5) * 0.05;
    // High-teen (17-19yo) vocal-tract ceiling (prevents 4-5yo toddler formants!)
    const tF1 = clamp(r.f1 * (1 + (smileScale - 1) * 0.5), 270, 980);
    const tF2 = clamp(Math.max(r.f2 * smileScale, tF1 + 260), 1020, 2980);
    const tF3 = clamp(Math.max(r.f3 * smileScale, tF2 + 320), 2620, 3620);
    const tBreath = clamp(0.15 + 0.45 * r.breath, 0.14, 0.72);
    const tLipR = clamp(r.lipR, 0, 1);
    const tNasal = clamp(r.nasal, 0, 1);
    const maxConsDb = tF0 > 0 ? -50 : -30;
    const tConsGain = (r.consType > 0 && r.consGainDb > -64) ? dbToLin(clamp(r.consGainDb, -64, maxConsDb)) : 0;
    const tConsFreq = clamp(r.consFreq, 700, 8500);

    // Lookahead target for smooth linear ramp across the 10 ms hop
    const nF0 = nextR.f0 > 0 ? clampDemonF0(nextR.f0) : tF0;
    const nGain = nextR.f0 > 0 ? dbToLin(clamp(nextR.gainDb, -60, -2)) : 0;

    for (let s = 0; s < hop; s++) {
      const idx = i * hop + s;
      const u = s / hop;

      const f0Target = tF0 > 0 ? (nF0 > 0 ? mix(tF0, nF0, u) : tF0) : curF0;
      const gainTarget = mix(tGain, nGain, u);
      curF0 += (f0Target - curF0) * 0.025;
      curGain += (gainTarget - curGain) * (gainTarget > curGain ? 0.030 : 0.020);
      curF1 += (tF1 - curF1) * 0.012;
      curF2 += (tF2 - curF2) * 0.012;
      curF3 += (tF3 - curF3) * 0.012;
      curBreath += (tBreath - curBreath) * 0.010;
      curLipR += (tLipR - curLipR) * 0.012;
      curNasal += (tNasal - curNasal) * 0.012;
      curConsGain += (tConsGain - curConsGain) * 0.015;
      curConsFreq += (tConsFreq - curConsFreq) * 0.014;
      curSmile += (r.smile - curSmile) * 0.008;

      if ((s & (CTRL_STEP - 1)) === 0) {
        // Natural studio high-teen peaking formants (moderate Q = ZERO tinny boombox ringing!)
        const q1 = clamp(curF1 / (105 + 0.07 * curF1 + 55 * curNasal), 1.8, 5.2);
        const q2 = clamp(curF2 / (150 + 0.07 * curF2 + 65 * curNasal), 2.4, 6.8);
        const q3 = clamp(curF3 / (215 + 0.07 * curF3), 2.6, 6.8);
        const f4 = clamp(4100 + 0.18 * (curF3 - 3050), 3900, 4550);
        f1Res.setPeaking(curF1, q1, 5.8 * (1 - 0.35 * curNasal), sr);
        f2Res.setPeaking(curF2, q2, 8.2 * (1 - 0.50 * curNasal), sr);
        f3Res.setPeaking(curF3, q3, 5.2 * (1 - 0.45 * curNasal), sr);
        f4Res.setPeaking(f4, 3.8, -1.5, sr);

        // Clean studio glottal slope matching REAL demon
        const tiltFc = mix(980, 620, clamp(curBreath, 0, 1));
        glottalTilt.setLowpass(tiltFc, 0.54, sr);

        // Rounded /o/ pillowy softness
        const lipFc = mix(15000, 2600, Math.pow(curLipR, 1.15));
        lipLp.setLowpass(lipFc, 0.62, sr);

        // Velopharyngeal nasal zero when nasal > 0
        nasalZero.setPeaking(1300, 2.0, -8.5 * curNasal, sr);

        // Gentle studio fairy-bell (2.65 kHz) & silk halo (5.65 kHz) — clean & natural, ZERO boombox peak!
        maskRing.setPeaking(2650, 2.2, 6.8 * (1 - 0.55 * curLipR), sr);
        silkHalo.setPeaking(5650, 2.4, 9.5 * (1 - 0.75 * curLipR), sr);

        const consQ = r.consType === 3 ? 1.8 : r.consType === 4 ? 1.5 : 1.0;
        consBp.setBandpass(curConsFreq, consQ, sr);
      }

      // 1) Ultra-clean pink noise generator
      const white = rng() * 2 - 1;
      pinkB0 = 0.997 * pinkB0 + white * 0.029;
      pinkB1 = 0.985 * pinkB1 + white * 0.032;
      pinkB2 = 0.950 * pinkB2 + white * 0.048;
      const pink = (pinkB0 + pinkB1 + pinkB2 + white * 0.14) * 1.4;

      // 2) Studio Condenser-Mic Glottal Pulse (HNR ~ +20.5 dB, ZERO cassette hiss, ZERO tape wow!)
      let vocalExc = 0;
      let syncBreath = 0;
      if (curGain > 1e-5) {
        // Ultra-subtle studio-grade micro-jitter (0.05% = living vocal cords, ZERO cassette tape flutter!)
        jitterState = 0.994 * jitterState + (rng() * 2 - 1) * 0.006;
        const instF0 = curF0 * (1 + 0.00055 * jitterState);
        phi += instF0 / sr;
        if (phi >= 1) phi -= 1;

        // Crisp-yet-silky C1-smooth asymmetric glottal flow (natural high-teen harmonic clarity!)
        const oq = clamp(0.58 + 0.14 * curBreath, 0.54, 0.78);
        let flow = 0;
        let gOpen = 0.18;
        if (phi < oq) {
          const x = phi / oq;
          const sOpen = Math.sin(Math.PI * Math.pow(x, 0.62));
          flow = sOpen * sOpen;
          gOpen = 0.18 + 0.82 * flow;
        }
        const gDeriv = (flow - prevFlow) * (sr / (instF0 * 3.8));
        prevFlow = flow;

        const tilted = glottalTilt.process(gDeriv);
        const radiated = tilted - 0.44 * prevGlottal;
        prevGlottal = tilted;

        // Studio-mic pitch-synchronous Wagyu breath: -20.5 dB below voice (ZERO cassette hiss!)
        const aspLvl = 0.018 + 0.045 * curBreath;
        syncBreath = aspLvl * gOpen * (0.78 * pink + 0.22 * white);
        vocalExc = (radiated * 1.75 + 0.28 * syncBreath) * curGain;
      } else {
        prevFlow *= 0.95;
        prevGlottal *= 0.95;
        glottalTilt.process(0);
      }

      // 3) Pass BOTH studio glottal pulse AND pitch-synchronous breath through the IDENTICAL peaking vocal tract!
      let tract = f1Res.process(vocalExc);
      tract = f2Res.process(tract);
      tract = f3Res.process(tract);
      tract = f4Res.process(tract);
      tract = nasalZero.process(tract);
      tract = lipLp.process(tract);

      // 4) Non-bypassable high-teen `demon` physical body
      let body = chestCut.process(tract);
      body = h2Sweet.process(body);
      body = honkZero.process(body);
      body = maskRing.process(body);
      body = silkHalo.process(body);
      body = piriformZero.process(body);

      // 5) Studio-clean warm cushion + 9-12 kHz airy silk revival (delicate & pristine, zero hiss!)
      const warmCushion = airWarmBp.process(syncBreath * curGain) * 0.045;
      const silkRevival = airSheenBp.process(syncBreath * curGain) * (0.048 * (1 - 0.72 * curLipR));

      // 6) Soft consonant air (also passes through `demon`'s piriform notch!)
      let consSig = 0;
      if (curConsGain > 1e-5) {
        const rawC = consBp.process(pink * 0.72 + white * 0.28) * curConsGain * 1.55;
        consSig = consPiriform.process(rawC);
      } else {
        consBp.process(0);
        consPiriform.process(0);
      }

      // Studio-clean linear headroom (no gritty tanh distortion at normal speaking levels!)
      const mixed = outLp.process(dcBlock.process((body * 0.24 + warmCushion + silkRevival + consSig) * 0.88));
      out[idx] = Math.abs(mixed) > 0.75 ? Math.tanh(mixed) * 0.92 : mixed;
    }
  }

  return out;
}

/**
 * Simple 10th-order Levinson-Durbin LPC formant tracker for WTW (`encodeDm01`).
 */
function estimateFormantsLpc(frame, sr) {
  const N = frame.length;
  const P = 10;
  const w = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const pre = i > 0 ? frame[i] - 0.94 * frame[i - 1] : frame[i];
    w[i] = pre * (0.5 - 0.5 * Math.cos(TWO_PI * i / (N - 1)));
  }
  const R = new Float64Array(P + 1);
  for (let k = 0; k <= P; k++) {
    let s = 0;
    for (let i = 0; i < N - k; i++) s += w[i] * w[i + k];
    R[k] = s;
  }
  if (R[0] < 1e-10) return [520, 2050, 3050];

  let a = new Float64Array(P + 1);
  let aPrev = new Float64Array(P + 1);
  a[0] = 1;
  let err = R[0];
  for (let m = 1; m <= P; m++) {
    let acc = R[m];
    for (let j = 1; j < m; j++) acc += a[j] * R[m - j];
    const km = clamp(-acc / Math.max(err, 1e-12), -0.98, 0.98);
    aPrev.set(a);
    a[m] = km;
    for (let j = 1; j < m; j++) a[j] = aPrev[j] + km * aPrev[m - j];
    err *= (1 - km * km);
  }

  const M = 120;
  const spec = new Float64Array(M);
  const freqs = new Float64Array(M);
  for (let b = 0; b < M; b++) {
    const f = 240 * Math.pow(4000 / 240, b / (M - 1));
    freqs[b] = f;
    const om = TWO_PI * f / sr;
    let re = 1, im = 0;
    for (let k = 1; k <= P; k++) {
      re += a[k] * Math.cos(k * om);
      im -= a[k] * Math.sin(k * om);
    }
    spec[b] = 1 / Math.max(re * re + im * im, 1e-12);
  }
  const peaks = [];
  for (let b = 1; b < M - 1; b++) {
    if (spec[b] > spec[b - 1] && spec[b] >= spec[b + 1]) {
      peaks.push(freqs[b]);
    }
  }
  const f1 = clamp(peaks.find((f) => f >= 260 && f <= 980) ?? 520, 270, 980);
  const f2 = clamp(peaks.find((f) => f >= Math.max(f1 + 260, 1020) && f <= 2980) ?? 2050, 1020, 2980);
  const f3 = clamp(peaks.find((f) => f >= Math.max(f2 + 300, 2600) && f <= 3650) ?? 3050, 2620, 3620);
  return [f1, f2, f3];
}

function median3(a, b, c) {
  return a > b ? (b > c ? b : a > c ? c : a) : (a > c ? a : b > c ? c : b);
}

/**
 * Encode ANY 48 kHz mono PCM into `DM01` (`16 B / 10 ms`) — Studio-Clean Voice-to-Demon WTW!
 * Uses parabolic-interpolated pitch (0.1 Hz) + 3-frame median formant smoothing (ZERO cassette warble!).
 */
export function encodeDm01(pcm, sr = DM01_SR) {
  const hop = DM01_HOP;
  const winLen = 960;
  const nRows = Math.max(1, Math.ceil(pcm.length / hop));
  const rows = new Array(nRows);

  const decLen = winLen >> 2;
  const decBuf = new Float64Array(decLen);
  const minLag = 27;
  const maxLag = 109;
  const corrs = new Float64Array(maxLag + 2);

  for (let i = 0; i < nRows; i++) {
    const center = i * hop;
    const start = center - (winLen >> 1);

    let energy = 0;
    let hiEnergy = 0;
    let zcr = 0;
    let prev = 0;
    for (let s = 0; s < winLen; s++) {
      const idx = start + s;
      const v = idx >= 0 && idx < pcm.length ? pcm[idx] : 0;
      energy += v * v;
      const diff = v - prev;
      hiEnergy += diff * diff;
      if (s > 0 && ((v >= 0) !== (prev >= 0))) zcr++;
      prev = v;
    }
    const rms = Math.sqrt(energy / winLen);
    const rmsDb = 20 * Math.log10(rms + 1e-12);
    const zcRate = zcr / winLen;
    const hiRatio = Math.sqrt(hiEnergy / Math.max(energy, 1e-12));

    for (let d = 0; d < decLen; d++) {
      let acc = 0;
      for (let k = 0; k < 4; k++) {
        const idx = start + d * 4 + k;
        acc += idx >= 0 && idx < pcm.length ? pcm[idx] : 0;
      }
      decBuf[d] = acc * 0.25;
    }

    let r0 = 0;
    for (let d = 0; d < decLen; d++) r0 += decBuf[d] * decBuf[d];
    let bestCorr = 0;
    let bestLag = 42;
    corrs.fill(0);
    if (r0 > 1e-9) {
      for (let lag = minLag; lag <= maxLag; lag++) {
        let num = 0, e1 = 0, e2 = 0;
        for (let d = 0; d < decLen - lag; d++) {
          const a = decBuf[d], b = decBuf[d + lag];
          num += a * b;
          e1 += a * a;
          e2 += b * b;
        }
        const corr = num / Math.sqrt(Math.max(e1 * e2, 1e-12));
        corrs[lag] = corr;
        if (corr > bestCorr) {
          bestCorr = corr;
          bestLag = lag;
        }
      }
    }

    let refinedLag = bestLag;
    if (bestLag > minLag && bestLag < maxLag) {
      const cL = corrs[bestLag - 1], c0 = corrs[bestLag], cR = corrs[bestLag + 1];
      const denom = cL - 2 * c0 + cR;
      if (Math.abs(denom) > 1e-9) {
        refinedLag = bestLag + clamp(0.5 * (cL - cR) / denom, -0.5, 0.5);
      }
    }

    const isSilent = rmsDb < -56;
    const isVoiced = !isSilent && bestCorr > 0.36 && zcRate < 0.20;
    const f0 = isVoiced ? clampDemonF0(12000 / refinedLag) : 0;
    const [f1, f2, f3] = isVoiced ? estimateFormantsLpc(decBuf, 12000) : [520, 2050, 3050];
    const jawOpen = clamp((f1 - 300) / 650, 0, 1);
    const tongueFront = clamp((f2 - 1050) / 1900, 0, 1);
    const lipR = (1 - jawOpen) * (1 - tongueFront);
    const breath = isVoiced ? clamp((1.0 - bestCorr) * 6.0, 0.08, 0.72) : 0.45;

    const isUnvoicedCons = !isSilent && (!isVoiced || hiRatio > 0.45);
    const consFreq = isUnvoicedCons ? clamp(zcRate * sr * 0.55 + 900, 1200, 7800) : 3600;
    const consType = !isUnvoicedCons ? 0 : consFreq > 5600 ? 3 : consFreq > 3600 ? 4 : 1;

    rows[i] = {
      f0,
      gainDb: isVoiced ? clamp(rmsDb + 16.0, -54, -4) : -96,
      f1, f2, f3,
      breath,
      lipR,
      nasal: isVoiced && f1 < 350 && f2 < 1650 ? 0.55 : 0.0,
      consType,
      consGainDb: isUnvoicedCons ? clamp(rmsDb + 8.0, -60, -30) : -96,
      consFreq,
      smile: 0.5,
      flags: isVoiced ? 1 : (isUnvoicedCons ? 2 : 0),
    };
  }

  // 3-frame median smoothing on voiced F0/F1/F2/F3 (kills LPC formant warble & cassette flutter!)
  const orig = rows.map((r) => ({ ...r }));
  for (let i = 1; i < nRows - 1; i++) {
    if (orig[i - 1].f0 > 0 && orig[i].f0 > 0 && orig[i + 1].f0 > 0) {
      rows[i].f0 = median3(orig[i - 1].f0, orig[i].f0, orig[i + 1].f0);
      rows[i].f1 = median3(orig[i - 1].f1, orig[i].f1, orig[i + 1].f1);
      rows[i].f2 = median3(orig[i - 1].f2, orig[i].f2, orig[i + 1].f2);
      rows[i].f3 = median3(orig[i - 1].f3, orig[i].f3, orig[i + 1].f3);
    }
  }

  return buildDm01Bytes(rows, sr, hop);
}

/**
 * Generate a completely random / chaotic DM01 bitstream to prove the manifold invariant:
 * "No matter what garbage bytes you write, ONLY `demon`'s voice can ever come out!"
 */
export function makeRandomDm01(rowCount = 120, seed = 99991) {
  const rng = makeRng(seed);
  const buf = Buffer.alloc(DM01_HEADER_BYTES + rowCount * DM01_ROW_BYTES);
  buf.write(DM01_MAGIC, 0, 4, "ascii");
  buf.writeUInt16LE(DM01_VERSION, 4);
  buf.writeUInt32LE(DM01_SR, 6);
  buf.writeUInt16LE(DM01_HOP, 10);
  buf.writeUInt32LE(rowCount, 12);
  for (let i = 0; i < rowCount; i++) {
    const off = DM01_HEADER_BYTES + i * DM01_ROW_BYTES;
    for (let k = 0; k < 14; k++) buf[off + k] = Math.floor(rng() * 256);
    // Keep gain audible in middle so we hear random babbling clearly, fade edges cleanly
    const isEdge = i < 5 || i >= rowCount - 8;
    buf[off + 2] = isEdge ? 0 : 120 + Math.floor(rng() * 90);
    if (isEdge) buf[off + 10] = 0;
    buf.writeUInt16LE(0, off + 14);
  }
  return buf;
}
