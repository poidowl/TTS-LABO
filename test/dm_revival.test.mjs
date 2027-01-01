/**
 * test/dm_revival.test.mjs — Countdown Falsification Gates for DM10 -> DM06 Revival
 *
 * Verifies every promotion gate in the DM01 Revival Blueprint:
 *   - DM10: 12 B / 10 ms speaker-neutral vessel, bit-exact .akina round-trip,
 *           FS01/132 energy conservation, and strict t+2 causality.
 *   - DM09: Eq. 4.1 respiratory & glottal aerodynamics + automatic high->mid->low tail shutoff.
 *   - DM08: Eq. 4.2 critically-damped 2nd-order organ dynamics + mask19 +-20 ms coarticulation.
 *   - DM07: Eq. 4.3 supraglottal charge/burst/frication/vowel regimes + <= 12 floats/100 lines.
 *   - DM06: Exact damper-free 31-DOF VesselOp invertibility (< 1e-11), Lie log/exp, privacy audit,
 *           and multi-speaker rendering (baritone -> announcer -> high female) from one 12 B score.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  DM_RANK,
  DM12_SR,
  DM12_HOP,
  encodeDm12,
  decodeDm12,
  formatAkina12,
  parseAkina12,
  computeTurbulenceDrive,
  integrateDmTrajectory,
  simulateDmTrajectory,
  dmRowToCanonicalState,
  dmToCanonicalStates,
  applyVesselExact,
  renderDmBytes,
  synthesizeDm,
  synthesizeDmSegments,
  resolveDmFromJapanese,
  segmentsToTargets,
  auditEnergyConservation,
  BUILT_IN_VESSELS,
  resolveVessel,
  auditVesselPrivacy,
  vesselLog,
  vesselExp,
  DM_PHONEMES,
  dm02RowsToDm12,
} from "../neon/dm/index.mjs";
import { evaluateEnv129 } from "../neon/dm/algebra.mjs";
import { makeAperiodicShare } from "../neon/dm/fs01.mjs";
import { resolveDemonDm02 } from "../neon/dm01/demon_dm02_resolver.mjs";
import { decodeDm02, parseDm02Bytes } from "../neon/dm01/dm02_body_codec.mjs";
import { measureAirCaress1D } from "../src/air_caress.mjs";
import { measureCrossBandLink1D } from "../src/cross_band_link.mjs";
import { evaluateMimi01 } from "../src/mimi_audit.mjs";
import { evaluateUnifiedGate } from "../src/unified_gate.mjs";
import { measureVowelSobriety } from "../src/vowel_svd_flight.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function bandRmsSeries(pcm, sr, fLo, fHi, startSec, endSec) {
  const win = Math.round(sr * 0.012);
  const step = Math.round(sr * 0.002);
  const freqs = [];
  for (let f = fLo; f <= fHi; f += 140) freqs.push(f);
  const out = [];
  const s0 = Math.round(sr * startSec);
  const s1 = Math.min(pcm.length - win, Math.round(sr * endSec));
  for (let s = s0; s <= s1; s += step) {
    let pSum = 0;
    for (const f of freqs) {
      const w = (2 * Math.PI * f) / sr;
      let re = 0;
      let im = 0;
      for (let k = 0; k < win; k++) {
        const x = pcm[s + k] * (0.5 - 0.5 * Math.cos((2 * Math.PI * k) / win));
        re += x * Math.cos(w * k);
        im -= x * Math.sin(w * k);
      }
      pSum += re * re + im * im;
    }
    out.push({ ms: (s / sr) * 1000, db: 10 * Math.log10(pSum / freqs.length + 1e-18) });
  }
  return out;
}

function spectralCentroidHz(pcm, sr, startSec, endSec, fMin = 500, fMax = 9000) {
  const s0 = Math.max(0, Math.round(startSec * sr));
  const s1 = Math.min(pcm.length, Math.round(endSec * sr));
  const n = s1 - s0;
  if (n < 64) return 0;
  let num = 0;
  let den = 0;
  for (let f = fMin; f <= fMax; f += 150) {
    const w = (2 * Math.PI * f) / sr;
    let re = 0;
    let im = 0;
    for (let k = 0; k < n; k++) {
      const x = pcm[s0 + k] * (0.5 - 0.5 * Math.cos((2 * Math.PI * k) / n));
      re += x * Math.cos(w * k);
      im -= x * Math.sin(w * k);
    }
    const p = re * re + im * im;
    num += f * p;
    den += p;
  }
  return den > 1e-18 ? num / den : 0;
}

function bandPowerShare(pcm, sr, fLo, fHi) {
  const N = 1024;
  const step = 960;
  let bPow = 0;
  let tPow = 0;
  const kLo = Math.max(1, Math.floor((fLo * N) / sr));
  const kHi = Math.ceil((fHi * N) / sr);
  const kMax = Math.ceil((8000 * N) / sr);
  for (let s = 0; s + N <= pcm.length; s += step) {
    for (let k = 1; k <= kMax; k++) {
      let re = 0;
      let im = 0;
      const w = (2 * Math.PI * k) / N;
      for (let n = 0; n < N; n++) {
        const x = pcm[s + n] * (0.5 - 0.5 * Math.cos((2 * Math.PI * n) / N));
        re += x * Math.cos(w * n);
        im -= x * Math.sin(w * n);
      }
      const p = re * re + im * im;
      tPow += p;
      if (k >= kLo && k <= kHi) bPow += p;
    }
  }
  return bPow / Math.max(1e-18, tPow);
}

test("DM10 Gate: 12 B/10 ms (9.6 kbps) format, bit-exact .akina round-trip, Fant All-Pole contrast, same-plan vs DM02, FS01 conservation & strict t+2 causality", () => {
  assert.equal(DM_RANK, "DM06");
  const rows = [
    { dPitchSt: null, subglottal: 0, glottalOq: 0.95, f1: 500, f2: 1500, f3: 2500, lipRound: 0, velumNasal: 0, constrDeg: 0, constrPlace: 0.5, supraglottalP: 0 },
    { dPitchSt: -14.25, subglottal: 0.72, glottalOq: 0.42, f1: 280, f2: 2450, f3: 1580, lipRound: 0.82, velumNasal: 0.65, constrDeg: 0.15, constrPlace: 0.72, supraglottalP: 0.08 },
    { dPitchSt: 18.5, subglottal: 0.88, glottalOq: 0.61, f1: 920, f2: 1210, f3: 3450, lipRound: 0.12, velumNasal: 0, constrDeg: 0.74, constrPlace: 0.46, supraglottalP: 0.48 },
  ];
  const bin = encodeDm12(rows);
  assert.equal(bin.byteLength, 16 + 3 * 12);
  const dec = decodeDm12(bin);
  assert.equal(dec.sr, DM12_SR);
  assert.equal(dec.hop, DM12_HOP);
  assert.equal(dec.rows[0].dPitchSt, null);
  assert.ok(Math.abs(dec.rows[1].dPitchSt - -14.25) < 0.01, "speaker-neutral negative semitones preserved (no F0 lock)");
  assert.ok(Math.abs(dec.rows[2].dPitchSt - 18.5) < 0.01, "speaker-neutral positive semitones preserved");
  assert.deepEqual(encodeDm12(dec.rows), bin, "binary decode->encode must be bit-exact");

  const akina = formatAkina12(bin);
  assert.deepEqual(parseAkina12(akina), bin, ".akina text score round-trip must be bit-exact");

  // Exhaustive 256-level perceptual sqrt pressure round-trip (binary + .akina)
  const sweep = Array.from({ length: 256 }, (_, q) => ({
    dPitchSt: q === 0 ? null : 0,
    subglottal: (q / 255) ** 2,
    glottalOq: 0.45,
    f1: 500,
    f2: 1500,
    f3: 2500,
    lipRound: 0,
    velumNasal: 0,
    constrDeg: 0,
    constrPlace: 0.5,
    supraglottalP: ((255 - q) / 255) ** 2,
  }));
  const sweepBin = encodeDm12(sweep);
  assert.deepEqual(parseAkina12(formatAkina12(sweepBin)), sweepBin, "all 256 sqrt pressure levels must round-trip bit-exact through .akina");

  // Fant (1960) All-Pole + HPC inter-vowel contrast: /a/ vs /i/ >= 20 dB in F1-F2 valley (938 Hz & 1500 Hz)
  const vowelEnv = (sym) => {
    const sp = DM_PHONEMES[sym];
    const st = dmRowToCanonicalState({
      dPitchSt: 0, subglottal: 0.75, glottalOq: 0.42,
      f1: sp.f1, f2: sp.f2, f3: sp.f3, lipRound: sp.lip,
      velumNasal: 0, constrDeg: 0, constrPlace: sp.place, supraglottalP: 0,
    }).state;
    const e = evaluateEnv129(st);
    return e.map((v) => v - e[3]); // relative to ~281 Hz H1 anchor
  };
  const envA = vowelEnv("a");
  const envI = vowelEnv("i");
  const envO = vowelEnv("o");
  assert.ok(envA[10] - envI[10] >= 20, `expected Fant all-pole /a/-/i/ contrast >= 20 dB at 938 Hz, got ${(envA[10] - envI[10]).toFixed(1)} dB`);
  assert.ok(envA[16] - envI[16] >= 20, `expected Fant all-pole /a/-/i/ contrast >= 20 dB at 1500 Hz, got ${(envA[16] - envI[16]).toFixed(1)} dB`);
  assert.ok(envA[16] - envO[16] >= 15, `expected Fant all-pole /a/-/o/ contrast >= 15 dB at 1500 Hz, got ${(envA[16] - envO[16]).toFixed(1)} dB`);

  // Blueprint DM10 `same-plan` gate: exact same DM02 plan rendered via old 7-branch IIR vs new DM10 -> FS01 -> Sparkless
  const dm02Bytes = resolveDemonDm02("おはよう、きょうもいいてんきだね。");
  const dm02Out = decodeDm02(dm02Bytes);
  const dm02Pcm = dm02Out instanceof Float32Array ? dm02Out : dm02Out.pcm;
  const dm10Same = renderDmBytes(dm02RowsToDm12(parseDm02Bytes(dm02Bytes)), { vessel: "demon", causalOnly: true });
  const cbl02 = measureCrossBandLink1D(dm02Pcm, DM12_SR);
  const cbl10 = measureCrossBandLink1D(dm10Same.pcm, DM12_SR);
  const sob02 = measureVowelSobriety(dm02Pcm, DM12_SR);
  const sob10 = measureVowelSobriety(dm10Same.pcm, DM12_SR);
  const ac10 = measureAirCaress1D(dm10Same.pcm, DM12_SR);
  const mud02 = bandPowerShare(dm02Pcm, DM12_SR, 40, 140);
  const mud10 = bandPowerShare(dm10Same.pcm, DM12_SR, 40, 140);
  const mid02 = bandPowerShare(dm02Pcm, DM12_SR, 1000, 2500);
  const mid10 = bandPowerShare(dm10Same.pcm, DM12_SR, 1000, 2500);
  assert.equal(ac10.electricClickFlag, false, "DM10 same-plan must be click-free");
  assert.equal(cbl10.status, "COHERENT", `expected DM10 same-plan COHERENT, got ${cbl10.diffCosine}`);
  assert.ok(cbl10.diffCosine > cbl02.diffCosine + 0.25, `DM10 Link (${cbl10.diffCosine}) must decisively beat DM02 (${cbl02.diffCosine})`);
  assert.ok(sob10.sobrietyScorePct >= 90 && sob10.sobrietyScorePct > sob02.sobrietyScorePct + 30, `DM10 Sobriety (${sob10.sobrietyScorePct}%) must beat DM02 (${sob02.sobrietyScorePct}%)`);
  assert.ok(mud10 < mud02, `DM10 <140 Hz mud (${(mud10 * 100).toFixed(3)}%) must be lower than DM02 (${(mud02 * 100).toFixed(3)}%)`);
  assert.ok(mid10 > mid02 * 3, `DM10 1-2.5 kHz Mid clarity (${(mid10 * 100).toFixed(2)}%) must exceed 3x DM02 (${(mid02 * 100).toFixed(2)}%)`);

  // Crystal harmonic purity lock: < 4 kHz on voiced vowels stays >= 99.5% pure harmonic (zero mid/low-band noise leak)
  const shareModal = makeAperiodicShare([0.05, 0.05, 0.1, 0.9, 0.92]);
  assert.ok(shareModal(1000) < 0.0001, `expected < 0.01% low-band noise at 1 kHz, got ${(shareModal(1000) * 100).toFixed(4)}%`);
  assert.ok(shareModal(3000) < 0.002, `expected < 0.2% noise at 3 kHz on modal vowels, got ${(shareModal(3000) * 100).toFixed(3)}%`);
  assert.ok(shareModal(4000) < 0.005, `expected < 0.5% noise at 4 kHz on modal vowels, got ${(shareModal(4000) * 100).toFixed(3)}%`);

  // MIMI_01 SOLO=PASS (0 events) + Zero-Mud consonant/pause/nasal cleanliness + demon velvet-silk separation
  const longText = "おはよう、きょうもいいてんきだね。ねえ、わたしのこえ、ちゃんととどいてる？";
  const longDemon = synthesizeDm(longText, { vessel: "demon" });
  const mimiSolo = evaluateMimi01(longDemon.pcm, DM12_SR).rules.SOLO;
  assert.equal(mimiSolo.status, "PASS", `expected MIMI_01 SOLO=PASS (0 events) on demon, got ${mimiSolo.count} events (+${mimiSolo.maxViolationDb} dB)`);
  const longDemonStock = synthesizeDm(longText, { vessel: "demon", connectHarmonics: false });
  assert.equal(longDemon.pcm.length, longDemonStock.pcm.length);
  for (let s = 240; s < longDemon.pcm.length; s += 480) {
    assert.ok(Object.is(longDemon.pcm[s], longDemonStock.pcm[s]), `Sparkless Connected must preserve exact frame-center sample ${s}`);
  }
  assert.throws(
    () => synthesizeDm("あ", { vessel: "demon", interiorBreathSwingDb: -1 }),
    RangeError,
    "negative interiorBreathSwingDb must throw RangeError",
  );
  // Zero-Mud regression lock: voiceless consonants (/h,k,t,p,s,sh,ch,ts/) have 0% voiced hum bleed & pauses reach clean NULL REST silence
  const unvOnly = synthesizeDmSegments(
    [{ sym: "a", ms: 80 }, { sym: "sh", ms: 80 }, { sym: "a", ms: 80 }, { sym: "sil", ms: 180 }, { sym: "k", ms: 60 }, { sym: "a", ms: 80 }],
    { vessel: "demon", leadMs: 60, tailMs: 80 },
  );
  const unvRows = decodeDm12(unvOnly.dmBytes).rows;
  for (let f = 14; f < 22; f++) {
    assert.equal(unvRows[f].dPitchSt, null, `voiceless /sh/ frame ${f} must not leak voiced hum`);
    assert.equal(unvOnly.fs01[16 + f * 132 + 2], 0, `voiceless /sh/ frame ${f} must emit zero ghost H1 atom`);
  }
  for (let f = 48; f < 54; f++) {
    assert.equal(unvRows[f].dPitchSt, null, `voiceless /k/ frame ${f} must not leak voiced hum`);
    assert.equal(unvOnly.fs01[16 + f * 132 + 2], 0, `voiceless /k/ frame ${f} must emit zero ghost H1 atom`);
  }
  const silNulls = unvOnly.frames.slice(30, 48).filter((x) => x === null).length;
  assert.ok(silNulls >= 10, `expected >= 100 ms clean NULL REST silence inside 180 ms pause, got ${silNulls * 10} ms`);

  // Zero-Shari autonomous regression lock: broadband 5.7-11.8 kHz air without >8 dB bandpass hiss cliff,
  // open /h/ upper-air presence (no 220 Hz-only mud), and natural smooth F0 fluidity (dF0 <= 0.16 st/10ms)
  const nLongFr = longDemon.frames.length;
  let vMidHi = 0, vTop = 0, uMidHi = 0, uTop = 0;
  const demDf0 = [];
  for (let i = 0; i < nLongFr; i++) {
    const o = 16 + i * 132;
    const isV = longDemon.fs01[o + 2] > 0;
    let pMid = 0, pTop = 0;
    for (let b = 28; b <= 32; b++) { const q = longDemon.fs01[o + 96 + b]; if (q > 0) pMid += 10 ** ((q - 210) / 20); }
    for (let b = 33; b <= 35; b++) { const q = longDemon.fs01[o + 96 + b]; if (q > 0) pTop += 10 ** ((q - 210) / 20); }
    if (isV) { vMidHi += pMid / 5; vTop += pTop / 3; } else { uMidHi += pMid / 5; uTop += pTop / 3; }
    if (i > 0 && longDemon.frames[i] && longDemon.frames[i - 1] && isV && longDemon.fs01[o - 132 + 2] > 0) {
      demDf0.push(Math.abs(12 * Math.log2(longDemon.frames[i].hz / longDemon.frames[i - 1].hz)));
    }
  }
  const vBandCliffDb = 10 * Math.log10((vMidHi + 1e-18) / (vTop + 1e-18));
  const uBandCliffDb = 10 * Math.log10((uMidHi + 1e-18) / (uTop + 1e-18));
  demDf0.sort((a, b) => a - b);
  const medDf0 = demDf0[demDf0.length >> 1] ?? 0;
  assert.ok(vBandCliffDb < 7.5, `voiced 5.7-8.4k vs 9.3-11.8k bandpass cliff too steep (${vBandCliffDb.toFixed(1)} dB >= 7.5 dB -> shari-shari risk)`);
  assert.ok(uBandCliffDb < 7.5, `unvoiced 5.7-8.4k vs 9.3-11.8k consonant cliff too steep (${uBandCliffDb.toFixed(1)} dB >= 7.5 dB)`);
  assert.ok(medDf0 <= 0.16, `expected natural smooth F0 median |dF0| <= 0.16 st/10ms, got ${medDf0.toFixed(3)} st`);

  const longHidam = synthesizeDm(longText, { vessel: "hidamari" });
  for (const [name, rendered] of [
    ["demon", longDemon], ["hidamari", longHidam],
    ["akina_mc", synthesizeDm(longText, { vessel: "akina_mc" })],
    ["neutral", synthesizeDm(longText, { vessel: "neutral" })],
  ]) {
    const g = evaluateUnifiedGate(rendered.pcm, rendered.sr);
    assert.equal(g.passed, true, name + ": " + g.checks.flatMap(c => c.defects));
    // Also require a real release and non-vacuum breathing at the source.
    const inv = g.raw.mirror.invariants;
    assert.ok(inv.localTailMs >= 18, name);
    assert.ok(inv.interiorPauseCount > 0, name);
    assert.equal(inv.deadPauseCount, 0, name);
    assert.ok(inv.hfShelfObservable && inv.hfShelfCliffDb < 16.5, name);
  }
  const mimiHidam = evaluateMimi01(longHidam.pcm, DM12_SR).rules.SOLO;
  assert.equal(mimiHidam.status, "PASS", `expected MIMI_01 SOLO=PASS (0 events) on hidamari, got ${mimiHidam.count} events (+${mimiHidam.maxViolationDb} dB)`);
  const demHi = bandPowerShare(longDemon.pcm, DM12_SR, 2000, 4000) / Math.max(1e-9, bandPowerShare(longDemon.pcm, DM12_SR, 180, 500));
  const hidHi = bandPowerShare(longHidam.pcm, DM12_SR, 2000, 4000) / Math.max(1e-9, bandPowerShare(longHidam.pcm, DM12_SR, 180, 500));
  const velvetSepDb = 10 * Math.log10(hidHi / Math.max(1e-9, demHi));
  assert.ok(velvetSepDb >= 7, `demon must preserve >= 7 dB velvet 2-4 kHz warmth vs bright hidamari, got ${velvetSepDb.toFixed(1)} dB`);

  // Full spoken sentence round-trip + FS01 exact power conservation
  const spokenDm = resolveDmFromJapanese("おはよう、きょうもいいてんきだね。");
  assert.deepEqual(parseAkina12(formatAkina12(spokenDm)), spokenDm);
  const rendered = renderDmBytes(spokenDm, { vessel: "hidamari" });
  const cons = auditEnergyConservation(rendered.frames);
  assert.ok(cons.conserved && cons.maxRelError < 1e-12, `FS01 energy not conserved: ${cons.maxRelError}`);

  // Strict t+2 causality (GUARDRAILS.md Rule #2)
  const baseT = segmentsToTargets(
    [{ sym: "a", ms: 120, dPitchSt: 1 }, { sym: "k", ms: 60, dPitchSt: 0 }, { sym: "a", ms: 120, dPitchSt: -1 }],
    { leadMs: 60, tailMs: 80 },
  );
  const altT = segmentsToTargets(
    [{ sym: "a", ms: 120, dPitchSt: 1 }, { sym: "k", ms: 60, dPitchSt: 0 }, { sym: "i", ms: 120, dPitchSt: 5 }],
    { leadMs: 60, tailMs: 80 },
  );
  let divergeFrame = 0;
  while (divergeFrame < baseT.length && JSON.stringify(baseT[divergeFrame]) === JSON.stringify(altT[divergeFrame])) {
    divergeFrame++;
  }
  assert.ok(divergeFrame >= 10, `expected divergeFrame >= 10, got ${divergeFrame}`);
  const pcmA = renderDmBytes(simulateDmTrajectory(baseT), { vessel: "hidamari", causalOnly: true, seed: 108 }).pcm;
  const pcmB = renderDmBytes(simulateDmTrajectory(altT), { vessel: "hidamari", causalOnly: true, seed: 108 }).pcm;
  const safeEndSample = (divergeFrame - 1) * DM12_HOP;
  for (let i = 0; i < safeEndSample; i++) {
    assert.equal(pcmA[i], pcmB[i], `causality violation at sample ${i} (< ${safeEndSample})`);
  }
});

test("DM09 Gate: Eq. 4.1 asymmetric P_sub/O_q dynamics produce automatic high->mid->low tail shutoff without staircase patches", () => {
  const targets = segmentsToTargets([{ sym: "a", ms: 260, dPitchSt: 1, dPitchEndSt: -1 }], { leadMs: 60, tailMs: 180 });
  const rows = integrateDmTrajectory(targets);
  // Check asymmetric P_sub rise faster than fall & O_q opening in tail
  const midOq = rows[18].glottalOq;
  const tailOq = rows[35].glottalOq;
  assert.ok(tailOq > midOq + 0.2, `expected O_q opening in tail: mid=${midOq}, tail=${tailOq}`);
  assert.ok(rows[8].subglottal > 0.4, "fast 22ms respiratory onset rise");
  assert.ok(rows[35].subglottal > 0.1 && rows[35].subglottal < rows[31].subglottal, "smooth 55ms respiratory tail decay");

  const res = renderDmBytes(encodeDm12(rows), { vessel: "hidamari" });
  const hi = bandRmsSeries(res.pcm, res.sr, 1800, 4800, 0.24, 0.44);
  const mid = bandRmsSeries(res.pcm, res.sr, 600, 1400, 0.24, 0.44);
  const low = bandRmsSeries(res.pcm, res.sr, 180, 460, 0.24, 0.44);
  const dropAt = (s, d) => {
    const pk = Math.max(...s.slice(0, 30).map((x) => x.db));
    return s.find((x) => x.ms >= 280 && x.db <= pk - d)?.ms ?? Infinity;
  };
  const hiMs = dropAt(hi, 15);
  const midMs = dropAt(mid, 15);
  const lowMs = dropAt(low, 15);
  assert.ok(
    hiMs < midMs && midMs < lowMs,
    `expected Genesis-Atom hi < mid < low -15dB shutoff cascade, got hi=${hiMs}ms mid=${midMs}ms low=${lowMs}ms`,
  );

  const ac = measureAirCaress1D(res.pcm, res.sr);
  assert.equal(ac.electricClickFlag, false, "tail decay must be click-free");
});

test("DM08 Gate: Eq. 4.2 organ-specific 2nd-order dynamics leave >= 85% recoverable +-20ms traces around masked short consonants", () => {
  const shortCons = ["r", "N", "m", "k", "t", "p"];
  const items = [];
  for (const c of shortCons) {
    for (const vL of ["a", "i", "e"]) {
      const t = segmentsToTargets(
        [{ sym: vL, ms: 90, dPitchSt: 1 }, { sym: c, ms: 30, dPitchSt: 0 }, { sym: "a", ms: 90, dPitchSt: -1 }],
        { leadMs: 40, tailMs: 40 },
      );
      const rows = integrateDmTrajectory(t);
      const refL = rows[8];
      const refR = rows[20];
      // Mask out the 30 ms consonant [13..15]; inspect ONLY flanking +-20 ms frames [11, 12, 16, 17]
      const feat = [];
      for (const [idx, ref] of [[11, refL], [12, refL], [16, refR], [17, refR]]) {
        const r = rows[idx];
        feat.push(
          (r.f1 - ref.f1) / 250,
          (r.f2 - ref.f2) / 600,
          (r.f3 - ref.f3) / 600,
          (r.glottalOq - ref.glottalOq) * 5,
          (r.lipRound - ref.lipRound) * 3,
          (r.velumNasal - ref.velumNasal) * 4,
          r.constrDeg * 4,
          r.constrPlace * 3,
          r.supraglottalP * 5,
        );
      }
      items.push({ c, feat });
    }
  }
  let hits = 0;
  for (let i = 0; i < items.length; i++) {
    const cur = items[i];
    let bestC = null;
    let bestD = Infinity;
    for (const c of shortCons) {
      const train = items.filter((x, j) => j !== i && x.c === c);
      const cent = cur.feat.map((_, d) => train.reduce((a, x) => a + x.feat[d], 0) / train.length);
      const dist = Math.sqrt(cur.feat.reduce((a, v, d) => a + (v - cent[d]) ** 2, 0));
      if (dist < bestD) { bestD = dist; bestC = c; }
    }
    if (bestC === cur.c) hits++;
  }
  const acc = hits / items.length;
  assert.ok(acc >= 0.85, `expected DM08 mask19 +-20ms accuracy >= 85%, got ${(acc * 100).toFixed(1)}% (${hits}/${items.length})`);
});

test("DM07 Gate: Eq. 4.3 oral charge/burst/frication/vowel regimes, place acoustics, and <= 12 floats / 100 lines core density", () => {
  // 1) Four physical regimes from one branch-free equation
  const eClosure = computeTurbulenceDrive(0.65, 0.99);
  const eBurst = computeTurbulenceDrive(0.55, 0.55);
  const eFric = computeTurbulenceDrive(0.38, 0.72);
  const eVowel = computeTurbulenceDrive(0.0, 0.0);
  assert.equal(eVowel, 0, "open vowel with drained oral pressure has zero oral turbulence");
  assert.ok(eClosure < 1e-4, `stop closure must be silent, got ${eClosure}`);
  assert.ok(eFric > 0.005, `steady fricative must generate turbulence, got ${eFric}`);
  assert.ok(eBurst > eFric * 2.5, `stop release burst (${eBurst}) must exceed steady frication (${eFric})`);

  // 2) Continuous place-of-articulation turbulence spectrum: /s/ (alveolar) > /sh/ (postalveolar) > /p/ (bilabial)
  const rS = synthesizeDmSegments([{ sym: "s", ms: 120 }, { sym: "a", ms: 80 }], { leadMs: 40, tailMs: 40 });
  const rSh = synthesizeDmSegments([{ sym: "sh", ms: 120 }, { sym: "a", ms: 80 }], { leadMs: 40, tailMs: 40 });
  const rP = synthesizeDmSegments([{ sym: "p", ms: 70 }, { sym: "a", ms: 80 }], { leadMs: 40, tailMs: 40 });
  const cS = spectralCentroidHz(rS.pcm, rS.sr, 0.06, 0.14);
  const cSh = spectralCentroidHz(rSh.pcm, rSh.sr, 0.06, 0.14);
  const cP = spectralCentroidHz(rP.pcm, rP.sr, 0.09, 0.12);
  assert.ok(cS > cSh + 700, `expected alveolar /s/ (${cS.toFixed(0)}Hz) > postalveolar /sh/ (${cSh.toFixed(0)}Hz)`);
  assert.ok(cSh > cP, `expected postalveolar /sh/ (${cSh.toFixed(0)}Hz) > bilabial /p/ (${cP.toFixed(0)}Hz)`);

  // 3) Architectural purity: core float density <= 12 / 100 lines and zero banned band-aid tables
  const coreFiles = ["format12.mjs", "dynamics.mjs", "canon_map.mjs", "fs01.mjs"];
  let totLines = 0;
  let totFloats = 0;
  for (const f of coreFiles) {
    const src = fs.readFileSync(path.join(REPO_ROOT, "neon/dm", f), "utf8");
    const codeOnly = src
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "")
      .replace(/(["'`])(?:\\.|(?!\1).)*\1/g, "");
    assert.ok(!/ATTACK_DB|RELEASE_DB|PAUSE_FLOOR|shapedEQ|rawEQ/.test(codeOnly), `banned band-aid symbol found in ${f}`);
    totLines += src.split("\n").length;
    totFloats += (codeOnly.match(/\b\d+\.\d+(?:e[+-]?\d+)?\b/gi) || []).length;
  }
  const density = (totFloats / totLines) * 100;
  assert.ok(density <= 12.0, `DM07 core float density ${density.toFixed(2)}/100 exceeds ceiling 12.0/100`);
});

test("DM06 Gate: Exact damper-free VesselOp invertibility (< 1e-11), Lie log/exp, privacy audit, and multi-speaker separation", () => {
  const dm = resolveDmFromJapanese("おはよう、きょうもいいてんきだね。");
  const { states, roles } = dmToCanonicalStates(dm);

  const pitchBySpeaker = {};
  for (const [name, vessel] of Object.entries(BUILT_IN_VESSELS)) {
    const priv = auditVesselPrivacy(vessel.toJSON());
    assert.equal(priv.ok, true, `privacy audit failed on ${name}: ${priv.errors.join("; ")}`);

    // Exact Lie log/exp round-trip
    const rt = vesselExp(vesselLog(vessel), name);
    assert.ok(Math.abs(vessel.lambda - rt.lambda) < 1e-12);
    assert.ok(Math.abs(vessel.pitchMeanSt - rt.pitchMeanSt) < 1e-12);
    assert.ok(Math.abs(vessel.c0 - rt.c0) < 1e-12);

    // Exact damper-free VocalState invertibility
    const fwd = applyVesselExact(states, roles, vessel);
    const back = applyVesselExact(fwd, roles, vessel.inverse());
    let maxErr = 0;
    for (let i = 0; i < states.length; i++) {
      if (!states[i]) continue;
      const e0 = evaluateEnv129(states[i]);
      const e1 = evaluateEnv129(back[i]);
      for (let k = 0; k < 129; k++) maxErr = Math.max(maxErr, Math.abs(e0[k] - e1[k]));
      maxErr = Math.max(maxErr, Math.abs(states[i].st - back[i].st), Math.abs(states[i].levelDb - back[i].levelDb));
      for (let j = 0; j < 5; j++) maxErr = Math.max(maxErr, Math.abs(states[i].sigma[j] - back[i].sigma[j]));
    }
    assert.ok(maxErr < 1e-11, `VesselOp ${name} not exact-invertible: maxErr=${maxErr}`);

    // Render identical 12 B DM through each speaker vessel
    const out = renderDmBytes(dm, { vessel });
    let peak = 0;
    for (let i = 0; i < out.pcm.length; i++) {
      assert.ok(Number.isFinite(out.pcm[i]), `non-finite sample on ${name}`);
      const a = Math.abs(out.pcm[i]);
      if (a > peak) peak = a;
    }
    assert.ok(peak > 0.02 && peak <= 1.0, `unexpected peak on ${name}: ${peak}`);
    const ac = measureAirCaress1D(out.pcm, out.sr);
    assert.equal(ac.electricClickFlag, false, `click detected on ${name}`);
    const cbl = measureCrossBandLink1D(out.pcm, out.sr);
    assert.equal(cbl.status, "COHERENT", `expected Cross-Band Link COHERENT on ${name}, got ${cbl.diffCosine}`);

    const activeHz = out.frames.filter(Boolean).map((f) => f.hz);
    pitchBySpeaker[name] = activeHz.reduce((a, b) => a + b, 0) / activeHz.length;
  }

  // Baritone < late-night < neutral < announcer < high female < bright
  assert.ok(pitchBySpeaker.haku_baritone < 150, `expected baritone < 150 Hz, got ${pitchBySpeaker.haku_baritone}`);
  assert.ok(pitchBySpeaker.haku_baritone < pitchBySpeaker.neutral && pitchBySpeaker.neutral < pitchBySpeaker.hidamari);
  assert.ok(pitchBySpeaker.hidamari > 260, `expected high female > 260 Hz, got ${pitchBySpeaker.hidamari}`);

  // Geodesic blend string works and passes privacy
  const blend = resolveVessel("hidamari:0.6+yorukaze:0.4");
  assert.equal(auditVesselPrivacy(blend.toJSON()).ok, true);
});

test("DM multilingual targets (f3Rhotic / lipRound) and unread-token rejection share the single kernel", () => {
  // English rhotic /er/ lowers F3 vs /a/; German /ue/ uses lipRound > 0.8
  const enR = synthesizeDmSegments([{ sym: "b", ms: 40 }, { sym: "er", ms: 140 }, { sym: "d", ms: 40 }], { vessel: "akina_mc" });
  const deU = synthesizeDmSegments([{ sym: "f", ms: 60 }, { sym: "ue", ms: 140 }, { sym: "r", ms: 30 }], { vessel: "akina_mc" });
  const enRows = decodeDm12(enR.dmBytes).rows;
  const deRows = decodeDm12(deU.dmBytes).rows;
  assert.ok(Math.min(...enRows.map((r) => r.f3)) < 1900, "rhotic /er/ reaches F3 < 1900 Hz");
  assert.ok(Math.max(...deRows.map((r) => r.lipRound)) > 0.75, "rounded /ue/ reaches lipRound > 0.75");

  // Unread ASCII token rejected cleanly unless explicit reading supplied
  assert.throws(() => synthesizeDm("renderFrame、テスト。"), { code: "DM02_READING_REQUIRED", token: "renderFrame" });
  const withReading = synthesizeDm("renderFrame、テスト。", { readings: { renderFrame: "れんだーふれーむ" } });
  const directKana = synthesizeDm("れんだーふれーむ、テスト。");
  assert.deepEqual(withReading.dmBytes, directKana.dmBytes);
  assert.deepEqual(withReading.pcm, directKana.pcm);
});
