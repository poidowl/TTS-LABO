/**
 * neon/dm/planner.mjs — Ultra-Thin Zero-EQ Symbolic Gesture Planner -> 12 B DM Targets
 *
 * Reuses `kanaToMoras` (including `DM02_READING_REQUIRED` unread-token protection) and
 * maps symbolic phonemes (Japanese + multilingual IPA targets using `f3Rhotic` & `lipRound`)
 * into speaker-neutral physiological targets. All temporal dynamics (attack/release inertia,
 * coarticulation, oral charge/release burst, VOT) emerge solely from `dynamics.mjs`.
 */

import { kanaToMoras } from "../dm01/demon_dm02_resolver.mjs";
import { DYNAMICS_PARAMS, integrateDmTrajectory } from "./dynamics.mjs";
import { encodeDm12 } from "./format12.mjs";

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const QUIET_PRESSURE = 0.28;

// Speaker-neutral canonical IPA targets (lambda = 1.0, 17.5 cm tract, zero EQ!)
// constrPlace: 0.05 bilabial | 0.20 labiodental | 0.45 alveolar | 0.70 postalveolar | 0.90 velar/glottal
export const DM_PHONEMES = Object.freeze({
  // Japanese & core vowels (Japanese /u/ is centralized/compressed [ɯ]; modal O_q ~ 0.40 -> ~0.44 after Eq. 4.1)
  a:  Object.freeze({ f1: 790, f2: 1400, f3: 2560, lip: 0.04, velum: 0.00, constr: 0.00, place: 0.35, voiced: 1, oq: 0.40, ms: 80 }),
  i:  Object.freeze({ f1: 285, f2: 2420, f3: 2920, lip: 0.00, velum: 0.00, constr: 0.00, place: 0.80, voiced: 1, oq: 0.39, ms: 72 }),
  u:  Object.freeze({ f1: 330, f2: 1680, f3: 2520, lip: 0.20, velum: 0.00, constr: 0.00, place: 0.25, voiced: 1, oq: 0.41, ms: 72 }),
  e:  Object.freeze({ f1: 485, f2: 2220, f3: 2800, lip: 0.02, velum: 0.00, constr: 0.00, place: 0.68, voiced: 1, oq: 0.40, ms: 80 }),
  o:  Object.freeze({ f1: 460, f2: 1050, f3: 2480, lip: 0.56, velum: 0.00, constr: 0.00, place: 0.16, voiced: 1, oq: 0.41, ms: 80 }),
  // Multilingual rounded & rhotic vowels (same kernel, zero language DSP branches)
  er: Object.freeze({ f1: 480, f2: 1380, f3: 1650, lip: 0.38, velum: 0.00, constr: 0.12, place: 0.68, voiced: 1, oq: 0.40, ms: 90 }),
  ue: Object.freeze({ f1: 300, f2: 2100, f3: 2550, lip: 0.86, velum: 0.00, constr: 0.00, place: 0.72, voiced: 1, oq: 0.40, ms: 85 }),
  oe: Object.freeze({ f1: 470, f2: 1680, f3: 2460, lip: 0.78, velum: 0.00, constr: 0.00, place: 0.62, voiced: 1, oq: 0.40, ms: 85 }),
  ae: Object.freeze({ f1: 700, f2: 1780, f3: 2620, lip: 0.00, velum: 0.00, constr: 0.00, place: 0.55, voiced: 1, oq: 0.40, ms: 90 }),
  eh: Object.freeze({ f1: 560, f2: 1860, f3: 2660, lip: 0.02, velum: 0.00, constr: 0.00, place: 0.60, voiced: 1, oq: 0.40, ms: 80 }),
  ih: Object.freeze({ f1: 400, f2: 2120, f3: 2780, lip: 0.00, velum: 0.00, constr: 0.00, place: 0.70, voiced: 1, oq: 0.40, ms: 70 }),
  ah: Object.freeze({ f1: 560, f2: 1320, f3: 2540, lip: 0.12, velum: 0.00, constr: 0.00, place: 0.45, voiced: 1, oq: 0.42, ms: 65 }),
  // Nasals, taps & nimble conversational glides
  N:  Object.freeze({ f1: 290, f2: 1200, f3: 2480, lip: 0.10, velum: 0.85, constr: 0.35, place: 0.82, voiced: 1, oq: 0.45, ms: 75 }),
  m:  Object.freeze({ f1: 270, f2: 1080, f3: 2450, lip: 0.35, velum: 0.88, constr: 0.72, place: 0.05, voiced: 1, oq: 0.45, ms: 42 }),
  n:  Object.freeze({ f1: 310, f2: 1750, f3: 2700, lip: 0.05, velum: 0.80, constr: 0.65, place: 0.45, voiced: 1, oq: 0.45, ms: 38 }),
  r:  Object.freeze({ f1: 360, f2: 1920, f3: 2640, lip: 0.05, velum: 0.00, constr: 0.58, place: 0.48, voiced: 1, oq: 0.42, ms: 26 }),
  l:  Object.freeze({ f1: 370, f2: 1240, f3: 2740, lip: 0.10, velum: 0.00, constr: 0.42, place: 0.45, voiced: 1, oq: 0.42, ms: 48 }),
  y:  Object.freeze({ f1: 285, f2: 2380, f3: 2900, lip: 0.00, velum: 0.00, constr: 0.22, place: 0.78, voiced: 1, oq: 0.40, ms: 28 }),
  w:  Object.freeze({ f1: 320, f2: 920,  f3: 2400, lip: 0.76, velum: 0.00, constr: 0.24, place: 0.08, voiced: 1, oq: 0.41, ms: 32 }),
  // Voiced obstruents
  b:  Object.freeze({ f1: 290, f2: 1050, f3: 2420, lip: 0.40, velum: 0.00, constr: 0.88, place: 0.05, voiced: 1, oq: 0.44, ms: 36 }),
  d:  Object.freeze({ f1: 310, f2: 1820, f3: 2740, lip: 0.05, velum: 0.00, constr: 0.86, place: 0.45, voiced: 1, oq: 0.44, ms: 36 }),
  g:  Object.freeze({ f1: 340, f2: 2020, f3: 2520, lip: 0.05, velum: 0.00, constr: 0.84, place: 0.88, voiced: 1, oq: 0.44, ms: 40 }),
  z:  Object.freeze({ f1: 320, f2: 1820, f3: 2740, lip: 0.05, velum: 0.00, constr: 0.70, place: 0.46, voiced: 1, oq: 0.50, ms: 48 }),
  j:  Object.freeze({ f1: 320, f2: 2150, f3: 2820, lip: 0.22, velum: 0.00, constr: 0.72, place: 0.70, voiced: 1, oq: 0.50, ms: 52 }),
  v:  Object.freeze({ f1: 350, f2: 1320, f3: 2480, lip: 0.28, velum: 0.00, constr: 0.68, place: 0.20, voiced: 1, oq: 0.50, ms: 45 }),
  // Voiceless stops (true silent closure + crisp Eq. 4.3 P_oral discharge)
  p:  Object.freeze({ f1: 300, f2: 1050, f3: 2400, lip: 0.42, velum: 0.00, constr: 1.00, place: 0.05, voiced: 0, oq: 0.90, ms: 52, isStop: true }),
  t:  Object.freeze({ f1: 320, f2: 1780, f3: 2840, lip: 0.05, velum: 0.00, constr: 1.00, place: 0.45, voiced: 0, oq: 0.90, ms: 52, isStop: true }),
  k:  Object.freeze({ f1: 350, f2: 2150, f3: 2380, lip: 0.05, velum: 0.00, constr: 1.00, place: 0.88, voiced: 0, oq: 0.90, ms: 56, isStop: true }),
  // Voiceless affricates (closure -> frication) & fricatives
  ts: Object.freeze({ f1: 320, f2: 1820, f3: 2760, lip: 0.05, velum: 0.00, constr: 1.00, place: 0.46, voiced: 0, oq: 0.92, ms: 68, isAffricate: true }),
  ch: Object.freeze({ f1: 320, f2: 2150, f3: 2840, lip: 0.26, velum: 0.00, constr: 1.00, place: 0.70, voiced: 0, oq: 0.92, ms: 68, isAffricate: true }),
  s:  Object.freeze({ f1: 320, f2: 1820, f3: 2760, lip: 0.05, velum: 0.00, constr: 0.72, place: 0.46, voiced: 0, oq: 0.92, ms: 76 }),
  sh: Object.freeze({ f1: 320, f2: 2180, f3: 2840, lip: 0.28, velum: 0.00, constr: 0.72, place: 0.70, voiced: 0, oq: 0.92, ms: 74 }),
  f:  Object.freeze({ f1: 360, f2: 1320, f3: 2480, lip: 0.32, velum: 0.00, constr: 0.72, place: 0.20, voiced: 0, oq: 0.92, ms: 64 }),
  th: Object.freeze({ f1: 360, f2: 1640, f3: 2560, lip: 0.05, velum: 0.00, constr: 0.72, place: 0.28, voiced: 0, oq: 0.92, ms: 64 }),
  h:  Object.freeze({ f1: 520, f2: 1580, f3: 2620, lip: 0.08, velum: 0.00, constr: 0.28, place: 0.92, voiced: 0, oq: 0.92, ms: 44 }),
  sil: Object.freeze({ f1: 500, f2: 1500, f3: 2500, lip: 0.00, velum: 0.00, constr: 0.00, place: 0.50, voiced: 0, oq: 0.95, ms: 80, isRest: true }),
});

const VOWEL_SET = new Set(["a", "i", "u", "e", "o", "er", "ue", "oe", "ae", "eh", "ih", "ah"]);
const VOICELESS_SET = new Set(["p", "t", "k", "ts", "ch", "s", "sh", "f", "th", "h"]);
const CASE_PARTICLES = new Set(["が", "を", "に", "で", "も", "の"]);
const FAST_PARTICLES = new Set(["の", "に", "を", "て", "で", "と", "は", "が", "も"]);
const NON_PARTICLE_NEXT = new Set(["ん", "ー", "っ", "が", "を", "に", "へ", "の"]);

/**
 * Expand a list of symbolic gesture segments into 10 ms target frames for `dynamics.mjs`.
 */
export function segmentsToTargets(segments, opts = {}) {
  const leadFrames = Math.max(0, Math.round((opts.leadMs ?? 60) / 10));
  const tailFrames = Math.max(0, Math.round((opts.tailMs ?? 150) / 10));
  const targets = [];

  const firstSpec = DM_PHONEMES[segments.find((s) => s.sym !== "sil")?.sym] ?? DM_PHONEMES.a;
  const makeRest = (refSpec, pitchSt) => ({
    uPhrase: 0,
    pTarget: 0,
    oqTarget: 0.72,
    voiced: 0,
    dPitchSt: pitchSt,
    f1: refSpec.f1,
    f2: refSpec.f2,
    f3: refSpec.f3,
    lipRound: refSpec.lip,
    velumNasal: 0,
    constrDeg: 0,
    constrPlace: refSpec.place,
  });

  let lastSpec = firstSpec;
  let lastPitch = segments.find((s) => Number.isFinite(s.dPitchSt))?.dPitchSt ?? 0;
  for (let i = 0; i < leadFrames; i++) targets.push(makeRest(firstSpec, lastPitch));

  // Let the last voiced gesture relax on the respiratory time scale. A
  // punctuation mark also requests one open-glottis breath in its allotted
  // time. An explicit IPA silence has no pressure command and stays at rest.
  const appendRest = (count, pitch, pressure) => {
    const prev = targets.at(-1);
    const tau = opts.dynamics?.tauOffSec ?? DYNAMICS_PARAMS.tauOffSec;
    for (let f = 0; f < count; f++) {
      const rest = makeRest(lastSpec, pitch);
      if (pressure !== undefined && prev?.voiced) {
        const release = Math.exp(-(f + 0.5) * 0.01 / tau);
        // Pressure follows a half-sine. The canonical jet model already
        // squares the pressure excess when converting it to breath power.
        const breath = pressure ? Math.sin(Math.PI * (f + 0.5) / count) : 0;
        rest.uPhrase = release + (1 - release) * breath;
        rest.pTarget = release * prev.pTarget + (1 - release) * (pressure || prev.pTarget);
        rest.oqTarget += release * (prev.oqTarget - rest.oqTarget);
        rest.voiced = release * prev.voiced;
      }
      targets.push(rest);
    }
  };

  for (let si = 0; si < segments.length; si++) {
    const seg = segments[si];
    const spec = DM_PHONEMES[seg.sym];
    if (!spec) throw new RangeError(`Unknown DM phoneme symbol: ${JSON.stringify(seg.sym)}`);
    const nFr = Math.max(1, Math.round((seg.ms ?? spec.ms) / 10));
    const p0 = Number.isFinite(seg.dPitchSt) ? seg.dPitchSt : lastPitch;
    const p1 = Number.isFinite(seg.dPitchEndSt) ? seg.dPitchEndSt : p0;
    lastPitch = p1;

    if (spec.isRest) {
      appendRest(nFr, p0, seg.pTarget);
      continue;
    }

    // Coarticulatory vowel anticipation: /h/ adopts vowel posture (65%), /y/ glides (35%), stops/affricates blend 20%
    const nextSeg = segments[si + 1];
    const nextSpec = nextSeg && DM_PHONEMES[nextSeg.sym] && VOWEL_SET.has(nextSeg.sym)
      ? DM_PHONEMES[nextSeg.sym]
      : null;
    const blendV = nextSpec
      ? (seg.sym === "h" ? 0.65 : seg.sym === "y" ? 0.35 : spec.isStop || spec.isAffricate ? 0.2 : 0)
      : 0;
    const f1 = spec.f1 * (1 - blendV) + (nextSpec ? nextSpec.f1 * blendV : 0);
    const f2 = spec.f2 * (1 - blendV) + (nextSpec ? nextSpec.f2 * blendV : 0);
    const f3 = spec.f3 * (1 - blendV) + (nextSpec ? nextSpec.f3 * blendV : 0);
    const lip = spec.lip * (1 - blendV) + (nextSpec ? nextSpec.lip * blendV : 0);

    const closeFr = spec.isStop ? Math.max(1, nFr - 1) : spec.isAffricate ? Math.max(1, Math.round(nFr * 0.36)) : 0;

    // Browman-Goldstein gestural overlap: last 20 ms of a vowel anticipates upcoming consonant locus
    const nextCons =
      VOWEL_SET.has(seg.sym) && nextSeg && DM_PHONEMES[nextSeg.sym] && !VOWEL_SET.has(nextSeg.sym) && !DM_PHONEMES[nextSeg.sym].isRest
        ? DM_PHONEMES[nextSeg.sym]
        : null;

    for (let f = 0; f < nFr; f++) {
      const u = nFr > 1 ? f / (nFr - 1) : 0.5;
      let constrDeg = spec.constr;
      if (spec.isStop && f >= closeFr) constrDeg = 0.44;
      else if (spec.isAffricate && f >= closeFr) constrDeg = 0.72;

      let place = spec.place;
      let velum = spec.velum;
      let f1Cur = f1;
      let f2Cur = f2;
      let f3Cur = f3;
      let lipCur = lip;

      if (nextCons && f >= nFr - 2) {
        const wAnt = f === nFr - 1 ? 0.55 : 0.25;
        f1Cur = f1 * (1 - wAnt) + nextCons.f1 * wAnt;
        f2Cur = f2 * (1 - wAnt) + nextCons.f2 * wAnt;
        f3Cur = f3 * (1 - wAnt) + nextCons.f3 * wAnt;
        lipCur = lip * (1 - wAnt) + nextCons.lip * wAnt;
        velum = velum * (1 - wAnt) + nextCons.velum * wAnt;
        place = place * (1 - wAnt) + nextCons.place * wAnt;
        constrDeg = constrDeg * (1 - 0.5 * wAnt) + nextCons.constr * (0.5 * wAnt);
      }

      targets.push({
        uPhrase: 1,
        pTarget: clamp(seg.pTarget ?? 0.76, 0.1, 1),
        oqTarget: clamp(seg.oqTarget ?? spec.oq, 0.25, 0.95),
        voiced: seg.voiced !== undefined ? Number(seg.voiced) : spec.voiced,
        dPitchSt: p0 + (p1 - p0) * u,
        f1: f1Cur,
        f2: f2Cur,
        f3: f3Cur,
        lipRound: lipCur,
        velumNasal: velum,
        constrDeg,
        constrPlace: place,
      });
    }
    lastSpec = spec;
  }

  appendRest(tailFrames, lastPitch, 0);
  return targets;
}

/**
 * Plan Japanese text into speaker-neutral gesture segments (pitch in relative semitones around 0 st).
 * Applies standard Japanese phonological long-vowel assimilation (`o+u -> oː`, `e+i -> eː` inside an AP),
 * natural accentual-phrase phrasing, and expressive conversational F0 / effort arcs.
 */
export function planJapaneseSegments(text, options = {}) {
  const speed = clamp(options.speed ?? 1, 0.5, 2);
  const moras = kanaToMoras(text, options);
  const clauses = [];
  let cur = { items: [], isComma: false, isQuestion: false, pauseAfter: null };
  for (const m of moras) {
    if (m.type === "pause") {
      if (cur.items.some((x) => x.type === "mora")) {
        Object.assign(cur, { isQuestion: Boolean(m.question), isComma: m.kind === "comma", pauseAfter: m.kind });
        clauses.push(cur);
        cur = { items: [], isComma: false, isQuestion: false, pauseAfter: null };
      }
    } else cur.items.push(m);
  }
  if (cur.items.some((x) => x.type === "mora")) clauses.push(cur);
  if (!clauses.length) throw new Error("planJapaneseSegments: empty text");

  const pauseMul = Math.exp(clamp(options.pauseScale ?? 0, -0.6, 0.8));
  const finalMul = Math.exp(clamp(options.finalLengthening ?? 0, -0.4, 0.5));
  const scaleMs = (ms) => Math.max(10, Math.round(ms / speed / 10) * 10);
  const segments = [];

  for (let ci = 0; ci < clauses.length; ci++) {
    const cl = clauses[ci];
    const aps = [[]];
    let pendGem = false;
    let lastMora = null;
    for (let i = 0; i < cl.items.length; i++) {
      const it = cl.items[i];
      if (it.type === "bound") { if (aps.at(-1).length) aps.push([]); continue; }
      if (it.type === "sokuon") { if (lastMora) pendGem = true; continue; }
      const nextK = cl.items.slice(i + 1).find((x) => x.type === "mora")?.k ?? "";
      const curAp = aps.at(-1);
      const m = { k: it.k, syms: [...it.syms], long: Boolean(it.long), acc: Boolean(it.acc), gem: pendGem };
      pendGem = false;
      const isOhayo = m.k === "は" && lastMora?.k === "お" && nextK === "よ";
      const isTopic = (m.k === "は" || m.k === "へ") && !isOhayo && curAp.length >= 1 && !NON_PARTICLE_NEXT.has(nextK);
      if (isTopic) m.syms = m.k === "は" ? ["w", "a"] : ["e"];

      // Standard Japanese vowel-lengthening assimilation: /o/ + う -> /oː/ (e.g. おはよう, きょう)
      if (m.k === "う" && m.syms.length === 1 && curAp.length >= 1) {
        const prevV = curAp.at(-1).syms.at(-1);
        if (prevV === "o") m.syms = ["o"];
      }

      curAp.push(m);
      lastMora = m;
      const rem = cl.items.slice(i + 1).filter((x) => x.type === "mora").length;
      const isCase = CASE_PARTICLES.has(m.k) && curAp.length >= 1 && nextK !== "ん" && nextK !== "ー" && !(m.k === "で" && nextK === "す");
      // Split after explicit adverbial と only when preceded by >= 3 moras (e.g. ちゃんと | とどいてる, never と | どいてる)
      const isToBreak = m.k === "と" && curAp.length >= 3 && rem >= 2 && nextK !== "ん";
      if (((isTopic || isCase || isToBreak) && rem >= 2) || (curAp.length >= 6 && rem >= 3)) aps.push([]);
    }
    const cleanAps = aps.filter((ap) => ap.length);
    const totM = cleanAps.reduce((a, ap) => a + ap.length, 0);
    let cm = 0;

    for (let ai = 0; ai < cleanAps.length; ai++) {
      const ap = cleanAps[ai];
      const M = ap.length;
      // Natural conversational Japanese F0 contour with phrase downstep (~7 st expressive span)
      const apTopSt = 2.0 - Math.min(ai, 2) * 1.45 - Math.min(ci, 2) * 0.45;
      const accIdx = ap.findIndex((m) => m.acc);
      const pNodes = new Array(M + 1);
      for (let j = 0; j <= M; j++) {
        if (accIdx === 0) {
          pNodes[j] = j === 0 ? apTopSt + 1.2 : apTopSt - 2.6 - 0.42 * (j - 1);
        } else if (accIdx > 0) {
          pNodes[j] = j <= accIdx
            ? apTopSt - 2.2 + (3.4 * j) / accIdx
            : apTopSt - 2.0 - 0.48 * (j - accIdx);
        } else {
          // Unmarked AP: crisp L->H initial rise, natural Tokyo downstep after peak nucleus
          const nuc = M >= 4 ? 2 : 1;
          if (j === 0) pNodes[j] = apTopSt - 2.2;
          else if (j <= nuc) pNodes[j] = apTopSt + 1.1 - 0.35 * (j - 1);
          else pNodes[j] = apTopSt - 1.3 - 0.58 * (j - nuc);
        }
      }
      // Question lift or warm conversational particle lilt (ね/よ/な) on final mora
      if (ai === cleanAps.length - 1) {
        const endK = ap[M - 1].k;
        if (cl.isQuestion) {
          pNodes[M] = Math.max(pNodes[M - 1] + 4.4, 2.0);
        } else if (!cl.isComma && (endK === "ね" || endK === "よ" || endK === "な")) {
          pNodes[M] = pNodes[M - 1] + 1.3;
        }
      }

      for (let j = 0; j < M; j++) {
        const m = ap[j];
        const uCl = totM > 1 ? cm / (totM - 1) : 0;
        const p0 = pNodes[j];
        const p1 = pNodes[j + 1];
        const pMid = 0.5 * (p0 + p1);
        const isLast = ai === cleanAps.length - 1 && j === M - 1;
        const isFastPart = j > 0 && !isLast && FAST_PARTICLES.has(m.k);
        // Living syllable loudness & breath contour (warm peaks, light particles, tender breathy tails)
        const baseP = 0.70 + 0.11 * pMid - 0.16 * uCl - (isFastPart ? 0.16 : 0) - (isLast ? (cl.isQuestion ? 0.08 : 0.18) : 0);
        const pTarget = clamp(baseP, QUIET_PRESSURE, 0.96);
        const oqAdj = isLast ? (cl.isQuestion ? 0.56 : 0.65) : isFastPart ? 0.48 : undefined;

        for (let s = 0; s < m.syms.length; s++) {
          const sym = m.syms[s];
          const spec = DM_PHONEMES[sym] ?? DM_PHONEMES.a;
          const isV = VOWEL_SET.has(sym) || sym === "N";
          const gemExtra = m.gem && s === 0 ? 50 : 0;
          const paceMul = isV ? (m.long ? 1.55 : isLast ? 1.35 * finalMul : isFastPart ? 0.84 : 0.96) : 1;
          const rawMs = spec.ms * paceMul + gemExtra;
          segments.push({
            sym,
            ms: scaleMs(rawMs),
            dPitchSt: p0 + (p1 - p0) * (s / m.syms.length),
            dPitchEndSt: p0 + (p1 - p0) * ((s + 1) / m.syms.length),
            pTarget: VOICELESS_SET.has(sym) ? Math.max(0.68, pTarget) : pTarget,
            oqTarget: isV && oqAdj ? oqAdj : undefined,
          });
        }
        cm++;
      }
    }

    if (ci + 1 < clauses.length && cl.pauseAfter) {
      const basePause = cl.pauseAfter === "comma" ? 170 : 390;
      segments.push({ sym: "sil", ms: scaleMs(basePause * pauseMul), pTarget: QUIET_PRESSURE });
    }
  }
  return segments;
}

/**
 * Compile Japanese text directly to speaker-neutral 12 B DM binary bytes.
 */
export function resolveDmFromJapanese(text, options = {}) {
  const segments = planJapaneseSegments(text, options);
  const targets = segmentsToTargets(segments, options);
  return encodeDm12(integrateDmTrajectory(targets, options.dynamics));
}
