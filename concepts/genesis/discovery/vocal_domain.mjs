/**
 * Vocal Operator Law-Discovery Domain (`vocal_operators`).
 *
 * Mounts the domain-independent `GenesisDiscoveryEngine` onto the Genesis
 * Vocal Operator Algebra (`VACUUM`, `FrameOp`, `TrajectoryOp`, `FS01/132 + Sparkless`)
 * and MIMI 0.1 ear — with zero recordings and zero raw per-phoneme FFT lookup tables.
 *
 * Modes:
 *   - `mode: "ear"`         : Zero-recording self-discovery from a flat robotic
 *                             metronome baseline into natural prosody, rhythm,
 *                             coarticulation, burst taming, and feathering laws.
 *   - `mode: "observation"` : Non-parrot symbolic law induction from reference
 *                             `(kana, pcm)` pairs generalizing to unseen scripts.
 */

import {
  CANONICAL_GESTURES,
  DEFAULT_VOICED_SIGMA,
  FrameOp,
  REF_F0_HZ,
  SR,
  TrajectoryOp,
  VACUUM,
  auditEnergyConservation,
  composeOps,
  evaluateEnv129,
  extractSpeakerProfile,
  invertWaveformToOperators,
  projectFs01_132,
  renderSparkless132,
} from "../operators/index.mjs";
import { kanaToMoras } from "../../akina/neon/resolver.mjs";
import { evaluateMimi01 } from "../../../src/mimi_audit.mjs";
import { measureCrossBandLink1D } from "../../../src/cross_band_link.mjs";
import { LawBook, defineDomain } from "./core.mjs";

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const lerp = (a, b, t) => a + (b - a) * t;
const round5 = (x) => Number(x.toFixed(5));

const VOWELS = new Set(["a", "i", "u", "e", "o"]);
const DEVOICED_VOWELS = new Set(["I", "U"]);
const NASALS = new Set(["m", "n", "N", "my", "ny"]);
const UNVOICED_STOPS = new Set(["k", "t", "p", "ky", "py", "ty", "kw"]);
const VOICED_STOPS = new Set(["g", "d", "b", "gy", "by", "dy", "gw"]);
const AFFRICATES = new Set(["ch", "ts"]);
const UNVOICED_FRICS = new Set(["s", "sh", "f", "h", "hy", "fy"]);
const VOICED_FRICS = new Set(["z", "j", "v"]);
const GLIDES = new Set(["y", "w", "r", "ry"]);

const BASE_PITCH_HZ = 265.0;
const BASE_ST = 12.0 * Math.log2(BASE_PITCH_HZ / REF_F0_HZ);
const BASE_LEVEL_DB = -25.0;
const BASE_CARRY = 0.06;
const BASE_SEG_HOPS = 10;
const BASE_PAUSE_HOPS = 14;

function isQuietObstruent(sym) {
  return UNVOICED_STOPS.has(sym) || AFFRICATES.has(sym) || UNVOICED_FRICS.has(sym) || sym === "cl";
}

function logitShift(p, delta) {
  if (p <= 0.0) return 0.0;
  if (p >= 1.0) return 1.0;
  const ez = Math.exp(clamp(delta, -40.0, 40.0));
  return (p * ez) / (1.0 - p + p * ez);
}

/**
 * Universal speaker-independent linguistic/physical feature vector available
 * at every Kana segment or pause (strictly causal within the current phrase).
 */
export const VOCAL_FEATURES = Object.freeze([
  { name: "tau", description: "Normalized phrase coordinate [0..1]", unit: {} },
  { name: "arch", description: "Respiratory phrase arch sin(pi * tau) [0..1]", unit: {} },
  { name: "tail", description: "Phrase-final ramp max(0, (tau-0.68)/0.32)^2 [0..1]", unit: {} },
  { name: "head", description: "Phrase-initial ramp max(0, 1-tau/0.25)^2 [0..1]", unit: {} },
  { name: "isNucleus", description: "1 for vowel/moraic nasal nucleus", unit: { phone_gate: 1 } },
  { name: "isObstruent", description: "1 for stop, affricate, fricative, or geminate closure", unit: { phone_gate: 1 } },
  { name: "isStop", description: "1 for stop/affricate/geminate closure", unit: { phone_gate: 1 } },
  { name: "isFricative", description: "1 for unvoiced/voiced fricative", unit: { phone_gate: 1 } },
  { name: "isNasal", description: "1 for nasal consonant or moraic N", unit: { phone_gate: 1 } },
  { name: "isPause", description: "1 for inter-phrase pause", unit: { phone_gate: 1 } },
  { name: "isLongPause", description: "1 for sentence-boundary pause (。, !, ?)", unit: { phone_gate: 1 } },
  { name: "isPhraseFinal", description: "1 on the last nucleus of a phrase", unit: { phone_gate: 1 } },
  { name: "isQuestion", description: "1 when phrase ends with '?'", unit: { phone_gate: 1 } },
  { name: "devoiceCtx", description: "1 for short i/u between quiet obstruents", unit: { phone_gate: 1 } },
  { name: "highVowel", description: "1 for i/u vowels", unit: { phone_gate: 1 } },
]);

const IDENTITY_VOCAL_OP = Object.freeze({
  dSt: 0.0,
  dDb: 0.0,
  dLogDur: 0.0,
  dCoartic: 0.0,
  dAlpha: 0.0,
  dLogLam: 0.0,
  breathMix: 0.0,
});

function composeVocalOps(a, b) {
  return {
    dSt: a.dSt + b.dSt,
    dDb: a.dDb + b.dDb,
    dLogDur: a.dLogDur + b.dLogDur,
    dCoartic: a.dCoartic + b.dCoartic,
    dAlpha: a.dAlpha + b.dAlpha,
    dLogLam: a.dLogLam + b.dLogLam,
    breathMix: 1.0 - (1.0 - a.breathMix) * (1.0 - b.breathMix),
  };
}

export const VOCAL_GENERATORS = Object.freeze({
  pitch_st: {
    min: -12.0,
    max: 12.0,
    neutral: 0.0,
    unit: { pitch_st: 1 },
    description: "Additive semitone pitch shift",
    toOp: (v) => ({ ...IDENTITY_VOCAL_OP, dSt: v }),
  },
  level_db: {
    min: -16.0,
    max: 10.0,
    neutral: 0.0,
    unit: { level_db: 1 },
    description: "Additive level shift (dB)",
    toOp: (v) => ({ ...IDENTITY_VOCAL_OP, dDb: v }),
  },
  log_dur: {
    min: -0.75,
    max: 0.75,
    neutral: 0.0,
    unit: { log_ratio: 1 },
    description: "Multiplicative segment duration in log space",
    toOp: (v) => ({ ...IDENTITY_VOCAL_OP, dLogDur: v }),
  },
  coartic_logit: {
    min: -2.5,
    max: 2.5,
    neutral: 0.0,
    unit: { log_ratio: 1 },
    description: "Additive logit shift on coarticulation carry",
    toOp: (v) => ({ ...IDENTITY_VOCAL_OP, dCoartic: v }),
  },
  tilt_alpha: {
    min: -1.2,
    max: 1.2,
    neutral: 0.0,
    unit: { level_db: 1 },
    description: "Additive spectral tilt shift (alpha)",
    toOp: (v) => ({ ...IDENTITY_VOCAL_OP, dAlpha: v }),
  },
  vtl_log_scale: {
    min: -0.32,
    max: 0.32,
    neutral: 0.0,
    unit: { log_ratio: 1 },
    description: "Log vocal-tract length dilation ln(lambda)",
    toOp: (v) => ({ ...IDENTITY_VOCAL_OP, dLogLam: v }),
  },
  breath_mix: {
    min: 0.0,
    max: 0.90,
    neutral: 0.0,
    unit: {},
    description: "Whisper/breath mixing ratio [0..0.9]",
    toOp: (v) => ({ ...IDENTITY_VOCAL_OP, breathMix: clamp(v, 0.0, 0.9) }),
  },
});

/**
 * Parse Kana text into phrase/segment plans with speaker-independent context features.
 */
export function parseKanaSegments(text) {
  const str = String(text)
    .normalize("NFKC")
    .trim()
    .replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
    .replace(/\s+/gu, " ");
  if (!str) throw new Error("Expected non-empty kana string");

  const moras = kanaToMoras(str);
  const parts = [];
  let cur = [];
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    const last = cur.at(-1);
    if ("ー'’".includes(c)) {
      if (last && c === "ー") last.long += 1;
      continue;
    }
    const m = moras.shift();
    if (!m) throw new Error(`Unreadable character '${c}' in kana`);
    if (" ,、.。!?・".includes(c)) {
      if (cur.length) {
        parts.push({ run: cur, bound: c });
        cur = [];
      } else if (parts.length && "?!。.".includes(c)) {
        parts.at(-1).bound = c;
      }
      continue;
    }
    let syms;
    if (c === "っ") {
      syms = ["cl"];
    } else {
      i += (m.k?.length || 1) - 1;
      syms = m.syms.slice();
      if (syms.length === 3 && syms[1] === "y") syms = [syms[0] + "y", syms[2]];
    }
    for (const s of syms) cur.push({ symbol: s, long: 0 });
  }
  if (cur.length) parts.push({ run: cur, bound: "" });
  if (!parts.length) throw new Error("No pronounceable kana found");

  const items = [];
  parts.forEach(({ run, bound }, group) => {
    const isQuestion = bound === "?" ? 1 : 0;
    const total = run.length;
    let lastNucleusIdx = -1;
    for (let i = total - 1; i >= 0; i--) {
      if (VOWELS.has(run[i].symbol) || run[i].symbol === "N") {
        lastNucleusIdx = i;
        break;
      }
    }
    const segs = run.map((e, idx) => {
      const sym = e.symbol;
      const tau = (idx + 0.5) / Math.max(1, total);
      const arch = Math.sin(Math.PI * clamp(tau, 0.0, 1.0));
      const tail = tau > 0.68 ? ((tau - 0.68) / 0.32) ** 2 : 0.0;
      const head = tau < 0.25 ? (1.0 - tau / 0.25) ** 2 : 0.0;
      const isNucleus = VOWELS.has(sym) || sym === "N" ? 1 : 0;
      const isStop = UNVOICED_STOPS.has(sym) || VOICED_STOPS.has(sym) || AFFRICATES.has(sym) || sym === "cl" ? 1 : 0;
      const isFricative = UNVOICED_FRICS.has(sym) || VOICED_FRICS.has(sym) ? 1 : 0;
      const isNasal = NASALS.has(sym) ? 1 : 0;
      const isObstruent = isStop || isFricative ? 1 : 0;
      const highVowel = sym === "i" || sym === "u" ? 1 : 0;
      const devoiceCtx =
        (sym === "i" || sym === "u") &&
        !e.long &&
        idx > 0 &&
        idx < total - 1 &&
        isQuietObstruent(run[idx - 1].symbol) &&
        isQuietObstruent(run[idx + 1].symbol)
          ? 1
          : 0;
      return {
        symbol: sym,
        long: e.long,
        group,
        features: {
          tau,
          arch,
          tail,
          head,
          isNucleus,
          isObstruent,
          isStop,
          isFricative,
          isNasal,
          isPause: 0,
          isLongPause: 0,
          isPhraseFinal: idx === lastNucleusIdx ? 1 : 0,
          isQuestion,
          devoiceCtx,
          highVowel,
        },
      };
    });
    items.push({ kind: "phrase", group, bound, isQuestion, segments: segs });
    if (group < parts.length - 1) {
      const isLongPause = "。.!?".includes(bound) ? 1 : 0;
      items.push({
        kind: "pause",
        group: -1,
        bound,
        features: {
          tau: 0,
          arch: 0,
          tail: 0,
          head: 0,
          isNucleus: 0,
          isObstruent: 0,
          isStop: 0,
          isFricative: 0,
          isNasal: 0,
          isPause: 1,
          isLongPause,
          isPhraseFinal: 0,
          isQuestion,
          devoiceCtx: 0,
          highVowel: 0,
        },
      });
    }
  });
  return items;
}

const BASE_SEG_CACHE = new Map();

function makeSegmentBaseOp(sym) {
  if (BASE_SEG_CACHE.has(sym)) return BASE_SEG_CACHE.get(sym);
  const g = CANONICAL_GESTURES[sym] ?? CANONICAL_GESTURES.a;
  let result;
  if (sym === "cl") {
    const op = composeOps(FrameOp.pink(), FrameOp.tract(g, { label: "cl" }), FrameOp.devoice(), FrameOp.setLevel(-62.0));
    result = { isQuiet: true, op, baseState: op.apply(VACUUM) };
  } else if (UNVOICED_STOPS.has(sym) || AFFRICATES.has(sym)) {
    const t = sym === "p" || sym === "py" ? 0.85 : sym === "k" || sym === "kw" ? 0.75 : 0.2;
    const op = composeOps(
      FrameOp.tilt(t),
      FrameOp.tract(g, { frication: true, turbGain: AFFRICATES.has(sym) ? 0.6 : 0.32, label: sym }),
      FrameOp.devoice(),
      FrameOp.setLevel(BASE_LEVEL_DB),
    );
    result = { isQuiet: true, op, baseState: op.apply(VACUUM) };
  } else if (UNVOICED_FRICS.has(sym)) {
    const t = sym === "s" || sym === "sh" ? -0.65 : sym === "f" ? 0.15 : 0.45;
    const op = composeOps(
      FrameOp.tilt(t),
      FrameOp.tract(g, { frication: true, turbGain: sym === "h" || sym === "hy" ? 0.22 : 0.85, label: sym }),
      FrameOp.devoice(),
      FrameOp.setLevel(BASE_LEVEL_DB),
    );
    result = { isQuiet: true, op, baseState: op.apply(VACUUM) };
  } else if (VOICED_FRICS.has(sym)) {
    const op = composeOps(
      FrameOp.tilt(0.45),
      FrameOp.tract(g, { frication: true, turbGain: 0.45, label: sym }),
      FrameOp.condense({ s: 0.72, st: BASE_ST, depth: 0.5, voicedSigma5: [0.05, 0.15, 0.38, 0.62, 0.78] }),
      FrameOp.setLevel(BASE_LEVEL_DB),
    );
    result = { isQuiet: false, op, baseState: op.apply(VACUUM) };
  } else {
    const isNasal = NASALS.has(sym);
    const vTilt = sym === "a" ? 0.85 : sym === "o" ? 1.15 : sym === "u" ? 1.3 : sym === "e" ? 0.95 : 1.0;
    const vSigma = isNasal ? [0.008, 0.03, 0.14, 0.32, 0.5] : DEFAULT_VOICED_SIGMA;
    const op = composeOps(
      FrameOp.tilt(vTilt),
      FrameOp.tract(g, { label: sym }),
      FrameOp.condense({ s: isNasal ? 0.94 : 1.0, st: BASE_ST, depth: 0.54, voicedSigma5: vSigma }),
      FrameOp.setLevel(BASE_LEVEL_DB),
    );
    result = { isQuiet: false, op, baseState: op.apply(VACUUM) };
  }
  BASE_SEG_CACHE.set(sym, result);
  return result;
}

const KANA_PLAN_CACHE = new Map();
function getCachedKanaItems(kana) {
  if (!KANA_PLAN_CACHE.has(kana)) KANA_PLAN_CACHE.set(kana, parseKanaSegments(kana));
  return KANA_PLAN_CACHE.get(kana);
}

/**
 * Execute a vocal `LawBook` onto any Kana string and emit Genesis frames,
 * optional 48 kHz Sparkless PCM, and a full per-segment causal firing trace.
 */
export function executeVocalLawBook(domain, lawBook, kana, { renderAudio = false, fastOnly = false, seed = 108 } = {}) {
  const items = getCachedKanaItems(kana);
  const states = fastOnly ? null : [];
  const trace = [];
  let rawOutOfRangeHz = 0;
  let totalHops = 18;

  if (!fastOnly) {
    for (let p = 0; p < 8; p++) states.push(null);
  }

  for (const item of items) {
    if (item.kind === "pause") {
      const { op: vOp, fired } = lawBook.operatorAt(domain, item.features);
      const hops = clamp(Math.round(BASE_PAUSE_HOPS * Math.exp(vOp.dLogDur)), 4, 60);
      totalHops += hops;
      if (!fastOnly) {
        for (let p = 0; p < hops; p++) states.push(null);
      }
      trace.push({
        kind: "pause",
        symbol: "_",
        hops,
        bound: item.bound,
        fired,
      });
      continue;
    }

    let prevState = null;
    let hasPrev = false;
    for (const seg of item.segments) {
      const { op: vOp, fired } = lawBook.operatorAt(domain, seg.features);
      const sym = seg.symbol;
      const baseHops = BASE_SEG_HOPS * (1 + seg.long);
      const hops = clamp(Math.round(baseHops * Math.exp(vOp.dLogDur)), 2, 28);
      totalHops += hops;
      const base = makeSegmentBaseOp(sym);
      const lam = clamp(Math.exp(vOp.dLogLam), 0.72, 1.42);
      const carry = hasPrev ? logitShift(BASE_CARRY, vOp.dCoartic) : 0.0;
      const segSt = base.baseState.st + vOp.dSt;
      const segLevelDb = base.baseState.levelDb + vOp.dDb;
      const lowSig0 = base.baseState.sigma[0] * (1.0 - vOp.breathMix) + vOp.breathMix;
      const lowSig1 = base.baseState.sigma[1] * (1.0 - vOp.breathMix) + vOp.breathMix;
      const isVoiced = !base.isQuiet && 0.5 * (lowSig0 + lowSig1) < 0.35;
      const segHz = REF_F0_HZ * Math.pow(2.0, segSt / 12.0);
      if (isVoiced && (segHz < 72.0 || segHz > 820.0)) rawOutOfRangeHz++;
      hasPrev = true;

      if (!fastOnly) {
        let effOp = base.op;
        if (vOp.dAlpha !== 0.0) effOp = effOp.then(FrameOp.tilt(vOp.dAlpha));
        if (lam !== 1.0) effOp = effOp.then(FrameOp.dilate(lam));
        if (vOp.dSt !== 0.0 || vOp.dDb !== 0.0) effOp = effOp.then(FrameOp.prosodyShift(vOp.dSt, vOp.dDb));
        if (vOp.breathMix > 0.0) effOp = effOp.then(FrameOp.whisper(vOp.breathMix));

        const targetState = effOp.apply(VACUUM);
        const targetEnv = evaluateEnv129(targetState);
        const prevEnv = prevState ? evaluateEnv129(prevState) : null;

        let segLastState = targetState;
        for (let j = 0; j < hops; j++) {
          const u = (j + 0.5) / hops;
          const c = prevEnv ? carry * Math.exp(-u * 2.8) : 0.0;
          let st;
          if (!prevEnv || c < 1e-4) {
            st = targetState;
          } else {
            const blendedEnv = prevEnv.map((pv, k) => c * pv + (1.0 - c) * targetEnv[k]);
            const blendedBody = prevState.body.map((pb, b) => c * pb + (1.0 - c) * targetState.body[b]);
            st = composeOps(
              FrameOp.setEnv129(blendedEnv, `${sym}_law`),
              new FrameOp({
                kSigma: [0, 0, 0, 0, 0],
                dSigma: targetState.sigma,
                kBody: [0, 0, 0, 0, 0, 0],
                dBody: blendedBody,
                kSt: 0,
                dSt: targetState.st,
                kLevel: 0,
                dLevel: targetState.levelDb,
                kDepth: 0,
                dDepth: targetState.depth,
              }),
            ).apply(VACUUM);
          }
          states.push(st);
          segLastState = st;
        }
        prevState = segLastState;
      }

      trace.push({
        kind: "seg",
        symbol: sym,
        group: seg.group,
        hops,
        tau: round5(seg.features.tau),
        dSt: round5(vOp.dSt),
        dDb: round5(vOp.dDb),
        dLogDur: round5(vOp.dLogDur),
        carry: round5(carry),
        dAlpha: round5(vOp.dAlpha),
        lambda: round5(lam),
        breathMix: round5(vOp.breathMix),
        levelDb: round5(segLevelDb),
        hz: round5(segHz),
        isQuiet: base.isQuiet,
        isVoiced,
        isObstruent: seg.features.isObstruent,
        isStop: seg.features.isStop,
        isFricative: seg.features.isFricative,
        isNucleus: seg.features.isNucleus,
        isPhraseFinal: seg.features.isPhraseFinal,
        isQuestion: seg.features.isQuestion,
        tail: seg.features.tail,
        tauRaw: seg.features.tau,
        fired,
      });
    }
  }
  const baselineHops = items.reduce(
    (a, it) => a + (it.kind === "pause" ? BASE_PAUSE_HOPS : it.segments.reduce((s, x) => s + BASE_SEG_HOPS * (1 + x.long), 0)),
    18,
  );
  if (fastOnly) {
    return {
      trajectory: null,
      frames: new Array(totalHops),
      fs132: null,
      wav: null,
      trace,
      energy: { conserved: true, maxRelErr: 0 },
      rawOutOfRangeHz,
      mimiSolo: 0,
      diffCosine: 1.0,
      baselineHops,
    };
  }

  for (let p = 0; p < 10; p++) states.push(null);

  const traj = new TrajectoryOp(
    states.length,
    () => ({
      states,
      events: trace.map((t) => ({ symbol: t.symbol, group: t.group ?? -1 })),
      boundary: states.at(-1) ?? null,
    }),
    [],
  );
  const { frames } = traj.toGenesisFrames();
  const energy = auditEnergyConservation(frames);

  let fs132 = null;
  let wav = null;
  let mimiSolo = 0;
  let diffCosine = 1.0;
  if (renderAudio) {
    fs132 = projectFs01_132(frames);
    wav = renderSparkless132(fs132, { seed });
    const mimi = evaluateMimi01(wav, SR);
    mimiSolo = mimi.rules.SOLO.events.length;
    diffCosine = measureCrossBandLink1D(wav, SR).diffCosine;
  }

  return {
    trajectory: traj,
    frames,
    fs132,
    wav,
    trace,
    energy,
    rawOutOfRangeHz,
    mimiSolo,
    diffCosine,
    baselineHops: items.reduce(
      (a, it) => a + (it.kind === "pause" ? BASE_PAUSE_HOPS : it.segments.reduce((s, x) => s + BASE_SEG_HOPS * (1 + x.long), 0)),
      18,
    ),
  };
}

/**
 * Convenience helper for executing a `LawBook` directly on Kana text.
 */
export function synthesizeWithVocalLawBook(kana, lawBook, opts = {}) {
  const dom = createVocalLawDomain({ mode: "ear" });
  return executeVocalLawBook(dom, lawBook, kana, { renderAudio: true, seed: opts.seed ?? 108 });
}

function summarizeAcousticTargetsFromFrames(frames) {
  let pk = -Infinity;
  for (const fr of frames) if (fr && fr.row[140] > pk) pk = fr.row[140];
  const thr = Number.isFinite(pk) ? pk - 36.0 : -66.0;
  const isAct = (fr) => fr !== null && fr.row[140] > thr;
  const isV = (fr) => isAct(fr) && 0.5 * (fr.row[129] ** 2 + fr.row[130] ** 2) < 0.32;

  const vSts = [];
  const vLvls = [];
  const oLvls = [];
  const phraseRuns = [];
  let curPhraseVSts = [];
  let inactiveRun = 0;
  let first = -1;
  let last = -1;
  for (let i = 0; i < frames.length; i++) {
    const fr = frames[i];
    if (!isAct(fr)) {
      inactiveRun++;
      if (inactiveRun >= 6 && curPhraseVSts.length) {
        phraseRuns.push(curPhraseVSts);
        curPhraseVSts = [];
      }
      continue;
    }
    inactiveRun = 0;
    if (first < 0) first = i;
    last = i;
    if (isV(fr)) {
      const st = 12.0 * Math.log2(Math.max(40.0, fr.hz) / BASE_PITCH_HZ);
      vSts.push(st);
      curPhraseVSts.push(st);
      vLvls.push(fr.row[140]);
    } else {
      oLvls.push(fr.row[140]);
    }
  }
  if (curPhraseVSts.length) phraseRuns.push(curPhraseVSts);

  const activeSpan = first >= 0 ? Math.max(1, last - first + 1) : 1;
  const meanSt = vSts.length ? vSts.reduce((a, b) => a + b, 0) / vSts.length : 0.0;
  const med = (arr) => {
    if (!arr.length) return 0.0;
    const s = arr.slice().sort((a, b) => a - b);
    return s[s.length >> 1];
  };
  const vLvl = vLvls.length ? med(vLvls) : BASE_LEVEL_DB;
  const oRelDb = oLvls.length ? clamp(med(oLvls) - vLvl, -15.0, 5.0) : -8.0;

  const validRuns = phraseRuns.filter((r) => r.length >= 9);
  const contourRuns = validRuns.length ? validRuns : vSts.length >= 9 ? [vSts] : [];
  let slopeSt = 0.0;
  let bowSt = 0.0;
  if (contourRuns.length) {
    let slopeAcc = 0.0;
    let bowAcc = 0.0;
    for (const run of contourRuns) {
      const t = Math.floor(run.length / 3);
      const s0 = run.slice(0, t).reduce((a, b) => a + b, 0) / t;
      const s1 = run.slice(t, -t).reduce((a, b) => a + b, 0) / Math.max(1, run.length - 2 * t);
      const s2 = run.slice(-t).reduce((a, b) => a + b, 0) / t;
      slopeAcc += clamp(s2 - s0, -5.0, 5.0);
      bowAcc += clamp(s1 - 0.5 * (s0 + s2), -4.0, 4.0);
    }
    slopeSt = slopeAcc / contourRuns.length;
    bowSt = bowAcc / contourRuns.length;
  }

  let qRiseSt = 4.2;
  const lastRun = phraseRuns.at(-1);
  if (lastRun && lastRun.length >= 8) {
    const tailN = Math.max(2, Math.floor(lastRun.length * 0.22));
    const midLo = Math.floor(lastRun.length * 0.45);
    const midHi = Math.max(midLo + 1, Math.floor(lastRun.length * 0.75));
    const tailMean = lastRun.slice(-tailN).reduce((a, b) => a + b, 0) / tailN;
    const midMean = lastRun.slice(midLo, midHi).reduce((a, b) => a + b, 0) / (midHi - midLo);
    if (tailMean - midMean > 0.6) {
      qRiseSt = clamp(tailMean - midMean, 1.8, 7.5);
    }
  }

  const prof = extractSpeakerProfile(frames, { name: "ObsRef" });
  return {
    meanSt,
    slopeSt,
    bowSt,
    qRiseSt,
    logLam: Math.log(clamp(prof.lambda / 1.12, 0.72, 1.38)),
    obsRelDb: oRelDb,
    activeSpan,
    meanAlpha: prof.meanAlpha,
  };
}

/**
 * Prepare an observation episode from raw `(kana, pcm, sr)` by extracting
 * compact target invariants (no audio retained on the resulting LawBook!).
 */
export function buildObservationEpisode({ id, kana, pcm, sr = SR }) {
  const inv = invertWaveformToOperators(pcm, { sr });
  const frames = inv.trajectory.toGenesisFrames().frames;
  return {
    id,
    kana,
    target: summarizeAcousticTargetsFromFrames(frames),
  };
}

function buildVocalBasisTemplates() {
  const tpls = [
    // Prosody & phrase contour (P)
    { generator: "pitch_st", when: "true", exprOf: (c) => `${Number(c.toFixed(3))}`, coeffs: [-8, -5, -2.5, 2.5, 5, 8], hypothesis: "Global voice pitch register shift" },
    { generator: "pitch_st", when: "true", exprOf: (c) => `${Number(c.toFixed(3))} * arch`, coeffs: [0.8, 1.6, 2.4, 3.2], hypothesis: "Respiratory pitch arch over each phrase" },
    { generator: "pitch_st", when: "true", exprOf: (c) => `${Number(c.toFixed(3))} * (tau - 0.5)`, coeffs: [-4, -2.5, -1.5, 1.5, 2.5], hypothesis: "Phrase-level pitch declination/slope" },
    { generator: "pitch_st", when: "isQuestion > 0", exprOf: (c) => `${Number(c.toFixed(3))} * tail`, coeffs: [2, 3.5, 5, 6.5], hypothesis: "Rising interrogative tail intonation" },
    // Level & burst taming (A / P)
    { generator: "level_db", when: "isObstruent > 0", exprOf: (c) => `${Number(c.toFixed(3))}`, coeffs: [-12, -9, -6, -3], hypothesis: "Attenuate harsh unvoiced obstruent burst level" },
    { generator: "level_db", when: "isStop > 0", exprOf: (c) => `${Number(c.toFixed(3))}`, coeffs: [-12, -9, -6, -3], hypothesis: "Soften plosive stop release energy" },
    { generator: "level_db", when: "isFricative > 0", exprOf: (c) => `${Number(c.toFixed(3))}`, coeffs: [-10, -7, -4], hypothesis: "Balance sibilant/fricative turbulence level" },
    { generator: "level_db", when: "true", exprOf: (c) => `${Number(c.toFixed(3))} * tail`, coeffs: [-8, -5, -2.5], hypothesis: "Smooth phrase-final amplitude feathering" },
    // Rhythm & mora elasticity (U)
    { generator: "log_dur", when: "true", exprOf: (c) => `${Number(c.toFixed(3))}`, coeffs: [-0.35, -0.2, 0.2, 0.35], hypothesis: "Global speaking rate adjustment" },
    { generator: "log_dur", when: "isObstruent > 0", exprOf: (c) => `${Number(c.toFixed(3))}`, coeffs: [-0.55, -0.35, -0.2], hypothesis: "Shorten consonants relative to vowel nuclei" },
    { generator: "log_dur", when: "isPhraseFinal > 0", exprOf: (c) => `${Number(c.toFixed(3))}`, coeffs: [0.15, 0.28, 0.42], hypothesis: "Phrase-final pre-boundary vowel lengthening" },
    { generator: "log_dur", when: "isLongPause > 0", exprOf: (c) => `${Number(c.toFixed(3))}`, coeffs: [0.25, 0.45, 0.65], hypothesis: "Distinguish sentence pauses from comma pauses" },
    // Articulatory coarticulation & tract (A / S)
    { generator: "coartic_logit", when: "isNucleus > 0", exprOf: (c) => `${Number(c.toFixed(3))}`, coeffs: [0.6, 1.2, 1.8, 2.2], hypothesis: "Smooth spectral transitions via coarticulation carry" },
    { generator: "vtl_log_scale", when: "true", exprOf: (c) => `${Number(c.toFixed(3))}`, coeffs: [-0.22, -0.12, -0.05, 0.05, 0.12, 0.22], hypothesis: "Vocal-tract length scaling ln(lambda)" },
    { generator: "tilt_alpha", when: "true", exprOf: (c) => `${Number(c.toFixed(3))}`, coeffs: [-0.5, -0.25, 0.25, 0.5], hypothesis: "Spectral brightness/tilt balance" },
    { generator: "breath_mix", when: "true", exprOf: (c) => `${Number(c.toFixed(3))} * tail`, coeffs: [0.12, 0.25, 0.4], hypothesis: "Gentle breathy phrase ending release" },
  ];
  return tpls;
}

/**
 * Create the Vocal Operator Law-Discovery Domain.
 */
export function createVocalLawDomain({ mode = "ear", refPitchHz = BASE_PITCH_HZ } = {}) {
  const isObs = mode === "observation";

  const domain = defineDomain({
    name: "vocal_operators",
    description: isObs
      ? "Non-parrot vocal law induction from (kana, pcm) observations"
      : "Zero-recording self-discovery from robotic metronome baseline via ear & physics",
    features: VOCAL_FEATURES,
    generators: VOCAL_GENERATORS,
    identityOp: IDENTITY_VOCAL_OP,
    composeOps: composeVocalOps,
    basisTemplates: buildVocalBasisTemplates,
    extractStepContexts(episode, _lawBook, evalResult) {
      const trace = evalResult?.exec?.trace || [];
      const rows = [];
      for (const s of trace) {
        if (s.kind !== "seg") continue;
        const tau = clamp(s.tauRaw ?? s.tau ?? 0, 0.0, 1.0);
        const arch = Math.sin(Math.PI * tau);
        const head = tau < 0.25 ? (1.0 - tau / 0.25) ** 2 : 0.0;
        let residual;
        if (!isObs) {
          const tgtSt = 1.6 * arch - 2.0 * (tau - 0.5) + (s.isQuestion ? 4.2 * (s.tail ?? 0) : 0.0);
          residual = tgtSt - (s.dSt ?? 0.0);
        } else {
          const t = episode.target || {};
          const curSt = 12.0 * Math.log2(Math.max(40.0, s.hz || refPitchHz) / refPitchHz);
          const tgtSt =
            (t.meanSt ?? 0.0) +
            (t.bowSt ?? 0.0) * arch +
            (t.slopeSt ?? 0.0) * (tau - 0.5) +
            (s.isQuestion ? (t.qRiseSt ?? 4.2) * (s.tail ?? 0.0) : 0.0);
          residual = tgtSt - curSt;
        }
        rows.push({
          tau,
          arch,
          tail: s.tail ?? 0,
          head,
          isNucleus: s.isNucleus ?? 0,
          isObstruent: s.isObstruent ?? 0,
          isStop: s.isStop ?? 0,
          isFricative: s.isFricative ?? 0,
          isPhraseFinal: s.isPhraseFinal ?? 0,
          isQuestion: s.isQuestion ?? 0,
          residual,
        });
      }
      return rows;
    },
    executeProgram(lawBook, kana, opts = {}) {
      return executeVocalLawBook(domain, lawBook, kana, opts);
    },
    evaluateEpisode(lawBook, episode, { fast = false } = {}) {
      const renderAudio = !fast;
      const exec = executeVocalLawBook(domain, lawBook, episode.kana, { renderAudio, fastOnly: fast, seed: 108 });
      const segs = exec.trace.filter((t) => t.kind === "seg");
      const pauses = exec.trace.filter((t) => t.kind === "pause");
      const obs = segs.filter((s) => s.isObstruent);
      const nuc = segs.filter((s) => s.isNucleus);

      let loss = 0.0;
      if (!isObs) {
        // Mode "ear": physical smoothness, respiratory pitch contour, mora elasticity, MIMI ear
        let obsBurstExcess = 0.0;
        for (const s of obs) {
          const excess = Math.max(0.0, s.levelDb - (BASE_LEVEL_DB - 8.5));
          obsBurstExcess += excess / 8.0;
        }
        obsBurstExcess = obs.length ? obsBurstExcess / obs.length : 0.0;

        let tailAbrupt = 0.0;
        const tailSegs = segs.filter((s) => s.tail > 0.25);
        for (const s of tailSegs) {
          const tgtTail = -4.5 * s.tail;
          tailAbrupt += Math.abs(s.dDb - tgtTail) / 4.5;
        }
        tailAbrupt = tailSegs.length ? tailAbrupt / tailSegs.length : 0.0;

        let carryGap = 0.0;
        for (const s of nuc) {
          carryGap += Math.abs(s.carry - 0.34) / 0.34;
        }
        carryGap = nuc.length ? carryGap / nuc.length : 0.0;

        let prosodyErr = 0.0;
        for (const s of segs) {
          const arch = Math.sin(Math.PI * clamp(s.tauRaw, 0, 1));
          const tgtSt = 1.6 * arch - 2.0 * (s.tauRaw - 0.5) + (s.isQuestion ? 4.2 * s.tail : 0.0);
          prosodyErr += Math.abs(s.dSt - tgtSt) / 3.0;
        }
        prosodyErr = segs.length ? prosodyErr / segs.length : 0.0;

        let rhythmErr = 0.0;
        let rCnt = 0;
        for (const s of obs) {
          rhythmErr += Math.abs(s.dLogDur - -0.35) / 0.35;
          rCnt++;
        }
        for (const s of segs.filter((x) => x.isPhraseFinal)) {
          rhythmErr += Math.abs(s.dLogDur - 0.28) / 0.28;
          rCnt++;
        }
        for (const p of pauses) {
          const isLong = p.bound && "。.!?".includes(p.bound);
          const tgt = isLong ? 0.45 : 0.0;
          rhythmErr += Math.abs(Math.log(p.hops / BASE_PAUSE_HOPS) - tgt) / 0.45;
          rCnt++;
        }
        rhythmErr = rCnt ? rhythmErr / rCnt : 0.0;

        loss =
          0.32 * obsBurstExcess +
          0.18 * tailAbrupt +
          0.18 * carryGap +
          0.32 * prosodyErr +
          0.26 * rhythmErr;
        if (renderAudio) {
          loss += 2.5 * exec.mimiSolo + 0.25 * Math.max(0.0, 0.45 - exec.diffCosine);
        }
      } else {
        // Mode "observation": match compact acoustic invariants from reference speech without memorizing phones
        const t = episode.target;
        const vSegs = segs.filter((s) => s.isVoiced);
        const meanSt = vSegs.length
          ? vSegs.reduce((a, s) => a + 12.0 * Math.log2(Math.max(40.0, s.hz) / refPitchHz), 0) / vSegs.length
          : 0.0;
        const meanObsDb = obs.length ? obs.reduce((a, s) => a + s.levelDb, 0) / obs.length : BASE_LEVEL_DB;
        const meanNucDb = nuc.length ? nuc.reduce((a, s) => a + s.levelDb, 0) / nuc.length : BASE_LEVEL_DB;
        const meanLogLam = vSegs.length ? vSegs.reduce((a, s) => a + Math.log(s.lambda), 0) / vSegs.length : 0.0;

        // Estimate slope/bow on generated phrase segments
        const slopes = [];
        const bows = [];
        const groups = new Map();
        for (const s of vSegs) {
          if (!groups.has(s.group)) groups.set(s.group, []);
          groups.get(s.group).push(s.dSt);
        }
        for (const vals of groups.values()) {
          if (vals.length >= 3) {
            slopes.push(vals.at(-1) - vals[0]);
            bows.push(vals[Math.floor(vals.length / 2)] - 0.5 * (vals[0] + vals.at(-1)));
          }
        }
        const genSlope = slopes.length ? slopes.reduce((a, b) => a + b, 0) / slopes.length : 0.0;
        const genBow = bows.length ? bows.reduce((a, b) => a + b, 0) / bows.length : 0.0;
        const activeSpan = Math.max(1, exec.frames.length - 18);
        const durErr = Math.abs(Math.log(activeSpan / Math.max(1, t.activeSpan)));

        loss =
          0.35 * (Math.abs(meanSt - t.meanSt) / 3.0) +
          0.20 * (Math.abs(genSlope - t.slopeSt) / 2.5) +
          0.16 * (Math.abs(genBow - t.bowSt) / 2.0) +
          0.22 * (Math.abs(meanLogLam - t.logLam) / 0.12) +
          0.18 * (Math.abs(meanObsDb - meanNucDb - t.obsRelDb) / 5.0) +
          0.20 * durErr;
        if (renderAudio) {
          loss += 2.5 * exec.mimiSolo;
        }
      }

      return { loss, exec };
    },
    falsifiers: [
      {
        id: "energy_conservation",
        description: "Frame power conservation holds & voiced pitch stays within [72, 820] Hz",
        check(_lawBook, _episodes, splitEval) {
          for (const r of splitEval.results) {
            if (!r.exec.energy.conserved) {
              return { ok: false, reason: `Energy conservation violated (err=${r.exec.energy.maxRelErr})` };
            }
            if (r.exec.rawOutOfRangeHz > 0) {
              return { ok: false, reason: `${r.exec.rawOutOfRangeHz} voiced segments outside [72, 820] Hz` };
            }
          }
          return { ok: true, reason: "Power conserved & pitch bounded" };
        },
      },
      {
        id: "mimi_solo_guard",
        description: "48 kHz Sparkless output triggers zero MIMI 0.1 SOLO events",
        check(_lawBook, _episodes, splitEval) {
          let totalSolo = 0;
          for (const r of splitEval.results) totalSolo += r.exec.mimiSolo;
          return {
            ok: totalSolo === 0,
            reason: totalSolo === 0 ? "SOLO=0" : `Detected ${totalSolo} MIMI 0.1 SOLO events`,
            metrics: { totalSolo },
          };
        },
      },
      {
        id: "anti_mute_cheat",
        description: "Blocks muting or burying speech (voiced mean level in [-34, -17] dB)",
        check(_lawBook, _episodes, splitEval) {
          for (const r of splitEval.results) {
            const vSegs = r.exec.trace.filter((t) => t.kind === "seg" && t.isNucleus);
            if (!vSegs.length) return { ok: false, reason: "No nucleus segments" };
            const meanLvl = vSegs.reduce((a, s) => a + s.levelDb, 0) / vSegs.length;
            if (meanLvl < -34.0 || meanLvl > -17.0) {
              return { ok: false, reason: `Nucleus mean level ${meanLvl.toFixed(1)} dB outside [-34, -17] dB` };
            }
            const voicedActive = r.exec.frames.filter(
              (f) => f && f.row[140] > -48.0 && 0.5 * (f.row[129] ** 2 + f.row[130] ** 2) < 0.38,
            ).length;
            const totalActive = r.exec.frames.filter((f) => f && f.row[140] > -48.0).length;
            if (totalActive === 0 || voicedActive / totalActive < 0.40) {
              return { ok: false, reason: `Voiced active fraction too low (${voicedActive}/${totalActive})` };
            }
          }
          return { ok: true, reason: "Audible & properly voiced" };
        },
      },
      {
        id: "anti_hiss_cheat",
        description: "Blocks turning voice into white-noise hiss or whisper-only",
        check(_lawBook, _episodes, splitEval) {
          for (const r of splitEval.results) {
            const vSegs = r.exec.trace.filter((t) => t.kind === "seg" && t.isNucleus);
            const meanAlphaShift = vSegs.length
              ? vSegs.reduce((a, s) => a + Math.abs(s.dAlpha), 0) / vSegs.length
              : 0;
            if (meanAlphaShift > 1.15) {
              return { ok: false, reason: `Excessive tilt shift |Δα|=${meanAlphaShift.toFixed(2)}` };
            }
            const meanBreath = vSegs.length
              ? vSegs.reduce((a, s) => a + s.breathMix, 0) / vSegs.length
              : 0;
            if (meanBreath > 0.38) {
              return { ok: false, reason: `Excessive breath/whisper cheat (mean breath=${meanBreath.toFixed(2)})` };
            }
          }
          return { ok: true, reason: "Harmonic identity preserved" };
        },
      },
      {
        id: "causal_prefix_and_duration",
        description: "Duration stays in [0.62x, 1.60x] & phrase-1 FS01/132 bytes are bit-identical under phrase-2 edit",
        check(lawBook, _episodes, splitEval) {
          for (const r of splitEval.results) {
            const ratio = r.exec.frames.length / Math.max(1, r.exec.baselineHops);
            if (ratio < 0.62 || ratio > 1.60) {
              return { ok: false, reason: `Duration ratio ${ratio.toFixed(2)} outside [0.62, 1.60]` };
            }
          }
          const e1 = executeVocalLawBook(domain, lawBook, "あきなのこえ、きこえる？", { renderAudio: false });
          const e2 = executeVocalLawBook(domain, lawBook, "あきなのこえ、ちがうぶん。", { renderAudio: false });
          const p1EndA = e1.frames.findIndex((f, idx) => idx > 10 && f === null);
          const p1EndB = e2.frames.findIndex((f, idx) => idx > 10 && f === null);
          if (p1EndA !== p1EndB || p1EndA <= 8) {
            return { ok: false, reason: `Causal prefix length changed (${p1EndA} vs ${p1EndB})` };
          }
          const b1 = projectFs01_132(e1.frames.slice(0, p1EndA));
          const b2 = projectFs01_132(e2.frames.slice(0, p1EndB));
          if (Buffer.compare(Buffer.from(b1), Buffer.from(b2)) !== 0) {
            return { ok: false, reason: "Causal prefix FS01/132 bytes leaked future phrase!" };
          }
          return { ok: true, reason: "Causal prefix bit-identical & duration bounded" };
        },
      },
    ],
  });

  return domain;
}

export const DEFAULT_EAR_TRAIN_KANA = Object.freeze([
  "あきなのこえ、きこえる？",
  "さくらがさく。かぜがふく。",
]);

export const DEFAULT_EAR_HOLDOUT_KANA = Object.freeze([
  "きいて、できた！",
  "そらがすみわたる、きょうもはれ。",
]);
