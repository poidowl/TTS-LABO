/**
 * Unified Instant-Speak Engine — Full-Discharge Pure-JS FS01 + Sparkless v2.
 *
 * Sole vocalization pipeline:
 *   distilled `orphan.voicelaws.json` (524.25s synthetic AA-battery corpus, 0s human recording)
 *     x relative `VesselOp` Lie group (`genesis.vessel.v1`)
 *     x symbolic `LawBook` (`genesis.lawbook.v1`)
 *     -> golden-angle `FS01` (132 B/10ms) -> unmodified `on_air/sparkless.cjs` (48 kHz)
 *
 * Zero WASM. Zero human recordings. Zero HuBERT. Zero PyWORLD. Zero neural weights.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generateWithPhonology } from "./phonology.mjs";
import { decodeWav } from "../../../src/wav.mjs";
import { evaluateMimi01 } from "../../../src/mimi_audit.mjs";
import { measureCrossBandLink1D } from "../../../src/cross_band_link.mjs";
import {
  BUILT_IN_VESSELS,
  FrameOp,
  REF_F0_HZ,
  SR,
  VACUUM,
  VesselOp,
  auditVesselFlowPrivacy,
  auditVesselPrivacy,
  composeOps,
  contourP1,
  contourP2,
  endingTailBasis,
  extractPersonaVessel,
  resampleTo48k,
  resolveVessel,
  resolveVesselFlow,
  toGenesisFrame,
  vesselDistance,
} from "../operators/index.mjs";
import {
  AlgebraicProposer,
  DEFAULT_DYNAMICS_HOLDOUT_EPISODES,
  DEFAULT_EAR_HOLDOUT_KANA,
  DEFAULT_EAR_TRAIN_KANA,
  GenesisDiscoveryEngine,
  LawBook,
  LoopbackLlmProposer,
  auditLawBook,
  buildObservationEpisode,
  createDiscoveryDomain,
  createVocalLawDomain,
  defaultEpisodesForDomain,
  defineDomain,
  listDiscoveryDomains,
  parseKanaSegments,
} from "../discovery/index.mjs";
import {
  compileFramesToFs01_132,
  renderFs01Sparkless,
} from "./fs01_vocalizer.mjs";
import {
  adaptVoiceLaws,
  auditVoiceLaws,
} from "./voicelaws_fit.mjs";
import { decodeGvox, isGvoxSpell } from "./gvox.mjs";
import { DEFAULT_SENTENCE, normalizeQuickstartText } from "./reading.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PRESET_DIR = path.join(__dirname, "presets");
export const DEFAULT_VOICELAWS_PATH = path.join(PRESET_DIR, "orphan.voicelaws.json");
export const DEFAULT_GVOX_PATH = path.join(PRESET_DIR, "orphan.gvox.txt");
export const DEFAULT_LAWBOOK_PATH = path.join(PRESET_DIR, "default.lawbook.json");
export const DEFAULT_VESSEL_PATH = path.join(PRESET_DIR, "orphan.vessel.json");
export const HIDAMARI_VESSEL_PATH = path.join(PRESET_DIR, "hidamari.vessel.json");

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const round5 = (x) => Number(Number(x).toFixed(5));

const _vocalDomain = createVocalLawDomain({ mode: "ear" });
let _cachedDefaultVoiceLaws = null;
let _defaultLawSig = null;

function tryDecodeGvoxSpec(spec) {
  if (spec instanceof Uint8Array || Buffer.isBuffer(spec)) {
    return decodeGvox(spec);
  }
  if (typeof spec === "string") {
    const s = spec.trim();
    if (!s) return null;
    if (isGvoxSpell(s)) return decodeGvox(s);
    if (s === "orphan.gvox") {
      return decodeGvox(fs.readFileSync(DEFAULT_GVOX_PATH, "utf8"));
    }
    if (/\.gvox\.txt$/i.test(s)) {
      return decodeGvox(fs.readFileSync(path.resolve(s), "utf8"));
    }
    if (/\.gvox$/i.test(s)) {
      return decodeGvox(fs.readFileSync(path.resolve(s)));
    }
  }
  return null;
}

export function loadDefaultVoiceLaws() {
  if (!_cachedDefaultVoiceLaws) {
    _cachedDefaultVoiceLaws = JSON.parse(fs.readFileSync(DEFAULT_VOICELAWS_PATH, "utf8"));
  }
  return _cachedDefaultVoiceLaws;
}

export function resolveQuickstartVoiceLaws(spec = null) {
  if (!spec || spec === "default" || spec === "orphan") {
    return loadDefaultVoiceLaws();
  }
  const gvox = tryDecodeGvoxSpec(spec);
  if (gvox) {
    if (!gvox.voiceLawsAudit.ok) {
      throw new Error(`GVOX voiceLaws audit failed: ${gvox.voiceLawsAudit.errors.join("; ")}`);
    }
    return gvox.voiceLaws;
  }
  const doc = typeof spec === "string"
    ? JSON.parse(fs.readFileSync(path.resolve(spec), "utf8"))
    : spec;
  const audit = auditVoiceLaws(doc);
  if (!audit.ok) {
    throw new Error(`VoiceLaws audit failed: ${audit.errors.join("; ")}`);
  }
  return doc;
}

export function loadDefaultLawBook() {
  const doc = JSON.parse(fs.readFileSync(DEFAULT_LAWBOOK_PATH, "utf8"));
  return LawBook.fromJSON(doc);
}

export function loadDefaultVessel() {
  const doc = JSON.parse(fs.readFileSync(DEFAULT_VESSEL_PATH, "utf8"));
  return VesselOp.fromJSON(doc);
}

export function loadHidamariVessel() {
  const doc = JSON.parse(fs.readFileSync(HIDAMARI_VESSEL_PATH, "utf8"));
  return VesselOp.fromJSON(doc);
}

function lawBookSignature(lb) {
  return JSON.stringify(lb.rules.map((r) => [r.id, r.generator, r.when, r.expr]));
}

function isDefaultLawBook(lb) {
  if (!_defaultLawSig) _defaultLawSig = lawBookSignature(loadDefaultLawBook());
  return lawBookSignature(lb) === _defaultLawSig;
}

export function resolveQuickstartLawBook(spec = DEFAULT_LAWBOOK_PATH) {
  if (spec instanceof LawBook) return spec;
  if (spec && typeof spec === "object") return LawBook.fromJSON(spec);
  const s = String(spec ?? "default").trim();
  if (!s || s === "default") return loadDefaultLawBook();
  if (s === "empty" || s === "none") return LawBook.empty("vocal_operators");
  const full = path.resolve(s);
  const doc = JSON.parse(fs.readFileSync(full, "utf8"));
  return LawBook.fromJSON(doc);
}

function getVesselRegistry() {
  return {
    orphan: loadDefaultVessel(),
    hidamari_quickstart: loadHidamariVessel(),
    ...BUILT_IN_VESSELS,
  };
}

function blendVesselSpec(spec) {
  const registry = getVesselRegistry();
  const terms = spec
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [rawId, rawW] = part.split(":").map((x) => x.trim());
      const w = rawW === undefined ? 1.0 : Number(rawW);
      if (!Number.isFinite(w) || w <= 0) {
        throw new RangeError(`Invalid vessel blend weight '${rawW}' in '${spec}'`);
      }
      const v = registry[rawId];
      if (!v) throw new Error(`Unknown vessel ID '${rawId}' in blend '${spec}'`);
      return { id: rawId, v, w };
    });
  if (!terms.length) throw new Error(`Empty vessel blend spec '${spec}'`);
  const totalW = terms.reduce((s, t) => s + t.w, 0);
  if (terms.length === 1) return terms[0].v;
  if (terms.length === 2) {
    const t = terms[1].w / totalW;
    const blended = terms[0].v.then(terms[0].v.inverse().then(terms[1].v).scale(t));
    return new VesselOp({
      ...blended.toJSON().S,
      ...blended.toJSON().P,
      ...blended.toJSON().U,
      ...blended.toJSON().A,
      name: `${terms[0].id}:${(1 - t).toFixed(2)}+${terms[1].id}:${t.toFixed(2)}`,
      description: `Geodesic blend of ${terms[0].id} and ${terms[1].id}`,
    });
  }
  return resolveVessel(spec);
}

export function resolveQuickstartVessel(spec = DEFAULT_VESSEL_PATH) {
  if (spec instanceof VesselOp) return spec;
  const gvox = tryDecodeGvoxSpec(spec);
  if (gvox) return gvox.vessel;
  if (spec && typeof spec === "object") return VesselOp.fromJSON(spec);
  const s = String(spec ?? "default").trim();
  if (!s || s === "default" || s === "orphan") return loadDefaultVessel();
  if (s === "hidamari" || s === "hidamari_quickstart") return loadHidamariVessel();
  if (s.includes("+") || s.includes(":")) return blendVesselSpec(s);
  if (Object.hasOwn(BUILT_IN_VESSELS, s)) return BUILT_IN_VESSELS[s];
  const full = path.resolve(s);
  if (fs.existsSync(full)) {
    const doc = JSON.parse(fs.readFileSync(full, "utf8"));
    return VesselOp.fromJSON(doc);
  }
  return resolveVessel(s);
}

export function listBuiltinVoices() {
  const entries = [loadDefaultVessel(), loadHidamariVessel(), ...Object.values(BUILT_IN_VESSELS)];
  const seen = new Set();
  const out = [];
  for (const v of entries) {
    if (seen.has(v.name)) continue;
    seen.add(v.name);
    const doc = v.toJSON();
    out.push({
      id: v.name,
      description: v.description,
      bytes: Buffer.byteLength(JSON.stringify(doc), "utf8"),
      vessel: doc,
    });
  }
  return out;
}

function buildLawFrameOp(vOp) {
  const ops = [];
  const lam = clamp(Math.exp(vOp.dLogLam), 0.72, 1.42);
  if (Math.abs(vOp.dAlpha) > 1e-9) ops.push(FrameOp.tilt(vOp.dAlpha));
  if (Math.abs(lam - 1.0) > 1e-9) ops.push(FrameOp.dilate(lam));
  if (Math.abs(vOp.dSt) > 1e-9 || Math.abs(vOp.dDb) > 1e-9) {
    ops.push(FrameOp.prosodyShift(vOp.dSt, vOp.dDb));
  }
  if (vOp.breathMix > 1e-9) ops.push(FrameOp.whisper(clamp(vOp.breathMix, 0.0, 0.9)));
  return ops.length ? composeOps(...ops) : FrameOp.identity();
}

function frameToVocalState(fr) {
  const curSt = 12.0 * Math.log2(Math.max(40.0, fr.hz) / REF_F0_HZ);
  return composeOps(
    FrameOp.setEnv129(fr.row.slice(0, 129)),
    new FrameOp({
      kSigma: [0, 0, 0, 0, 0],
      dSigma: fr.row.slice(129, 134).map((a) => clamp(a, 0.0, 1.0) ** 2),
      kBody: [0, 0, 0, 0, 0, 0],
      dBody: fr.row.slice(134, 140),
      kSt: 0,
      dSt: curSt,
      kLevel: 0,
      dLevel: fr.row[140],
      kDepth: 0,
      dDepth: 0,
    }),
  ).apply(VACUUM);
}

function applyRelativeVesselToFrames(frames, rel, basePitchSt = 7.376) {
  const out = frames.slice();
  let i = 0;
  while (i < out.length) {
    if (!out[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < out.length && out[j]) j++;
    const pLen = j - i;
    for (let t = i; t < j; t++) {
      const fr = out[t];
      const tau = (t - i + 0.5) / pLen;
      const tail = endingTailBasis(tau);
      const lowAp = 0.5 * (fr.row[129] ** 2 + fr.row[130] ** 2);
      const role = lowAp < 0.35 ? "nucleus" : "obstruent";
      const curSt = 12.0 * Math.log2(Math.max(40.0, fr.hz) / REF_F0_HZ);

      const terms = [];
      for (let idx = 0; idx < 4; idx++) {
        terms.push({
          scale: 1.0,
          weight: clamp(rel.cavityCos[idx] * 0.45, -1.2, 1.2),
          spec: { kind: "logfourier", order: idx + 1, trig: "cos" },
        });
        terms.push({
          scale: 1.0,
          weight: clamp(rel.cavitySin[idx] * 0.45, -1.2, 1.2),
          spec: { kind: "logfourier", order: idx + 1, trig: "sin" },
        });
      }

      const op = new FrameOp({
        lambda: clamp(rel.lambda, 0.72, 1.38),
        kEnv: 1.0,
        alpha: clamp(rel.dAlpha * 0.65, -0.8, 0.8),
        c0: 0.0,
        terms,
        kSigma: rel.sigmaScale.map(
          (s) => clamp(Math.pow(s, 0.55), 0.5, 1.8) * Math.exp(clamp(rel.endingBreathLogit, -0.6, 0.8) * tail),
        ),
        dSigma: [0, 0, 0, 0, 0],
        kBody: [rel.lambda, rel.lambda, rel.lambda, 1, 1, 1],
        dBody: [0, 0, 0, 0, 0, 0],
        kSt: 0,
        dSt:
          basePitchSt +
          clamp(rel.pitchRangeScale, 0.65, 1.45) * (curSt - basePitchSt) +
          rel.pitchMeanSt +
          rel.slopeSt * contourP1(tau) +
          rel.bowSt * contourP2(tau) +
          rel.endingSt * tail,
        kLevel: 1.0,
        dLevel:
          rel.levelShiftDb +
          clamp(rel.endingFeatherDb * 0.35, -3.5, 1.5) * tail +
          (role === "obstruent" ? clamp(rel.releaseGainDb * 0.35, -2.5, 1.5) : 0.0),
        kDepth: clamp(rel.depthScale, 0.5, 1.5),
        dDepth: 0.0,
      });

      out[t] = toGenesisFrame(op.apply(frameToVocalState(fr)));
    }
    i = j;
  }
  return out;
}

const STATIC_PROBE_FEATURES = Object.freeze({
  tau: 0.5,
  arch: 0,
  tail: 0,
  head: 0,
  isNucleus: 0,
  isObstruent: 0,
  isStop: 0,
  isFricative: 0,
  isNasal: 0,
  isPause: 0,
  isLongPause: 0,
  isPhraseFinal: 0,
  isQuestion: 0,
  devoiceCtx: 0,
  highVowel: 0,
});

function applyCustomLawDeltasToFrames(
  frames,
  defaultLaws,
  customLaws,
  lawPlanItems,
  { stripStaticSpeakerShifts = false } = {},
) {
  // When activeVoiceLaws/vessel already carry speaker register & VTL, prevent raw
  // metronome-relative observation laws (`when: "true"` static pitch_st / vtl_log_scale)
  // from double-shifting the speaker's F0 octave or vocal tract length.
  const baseStatic = stripStaticSpeakerShifts
    ? defaultLaws.operatorAt(_vocalDomain, STATIC_PROBE_FEATURES).op
    : null;
  const custStatic = stripStaticSpeakerShifts
    ? customLaws.operatorAt(_vocalDomain, STATIC_PROBE_FEATURES).op
    : null;
  const staticPitchOffset = stripStaticSpeakerShifts ? custStatic.dSt - baseStatic.dSt : 0.0;
  const staticVtlOffset = stripStaticSpeakerShifts ? custStatic.dLogLam - baseStatic.dLogLam : 0.0;

  // Group active phrase spans in generated frames
  const spans = [];
  let i = 0;
  while (i < frames.length) {
    if (!frames[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < frames.length && frames[j]) j++;
    spans.push([i, j]);
    i = j;
  }
  const phrases = lawPlanItems.filter((it) => it.kind === "phrase");
  const out = frames.slice();

  for (let pIdx = 0; pIdx < Math.min(spans.length, phrases.length); pIdx++) {
    const [lo, hi] = spans[pIdx];
    const segs = phrases[pIdx].segments;
    if (!segs.length || hi <= lo) continue;

    const deltas = segs.map((seg) => {
      const a = defaultLaws.operatorAt(_vocalDomain, seg.features).op;
      const b = customLaws.operatorAt(_vocalDomain, seg.features).op;
      return {
        dSt: b.dSt - a.dSt - staticPitchOffset,
        dDb: b.dDb - a.dDb,
        dAlpha: b.dAlpha - a.dAlpha,
        dLogLam: b.dLogLam - a.dLogLam - staticVtlOffset,
        breathMix: Math.max(0.0, b.breathMix - a.breathMix),
      };
    });

    const pLen = hi - lo;
    for (let t = lo; t < hi; t++) {
      const u = (t - lo + 0.5) / pLen;
      const sIdx = Math.min(deltas.length - 1, Math.floor(u * deltas.length));
      const d = deltas[sIdx];
      if (
        Math.abs(d.dSt) < 1e-9 &&
        Math.abs(d.dDb) < 1e-9 &&
        Math.abs(d.dAlpha) < 1e-9 &&
        Math.abs(d.dLogLam) < 1e-9 &&
        d.breathMix < 1e-9
      ) {
        continue;
      }
      const op = buildLawFrameOp(d);
      out[t] = toGenesisFrame(op.apply(frameToVocalState(out[t])));
    }
  }
  return out;
}

function applyFlowToFrames(frames, flow, basePitchSt = 7.376) {
  const out = frames.slice();
  let i = 0;
  while (i < out.length) {
    if (!out[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < out.length && out[j]) j++;
    const pLen = j - i;
    for (let t = i; t < j; t++) {
      const fr = out[t];
      const tau = (t - i + 0.5) / pLen;
      const rel = flow.at(tau);
      const tail = endingTailBasis(tau);
      const lowAp = 0.5 * (fr.row[129] ** 2 + fr.row[130] ** 2);
      const role = lowAp < 0.35 ? "nucleus" : "obstruent";
      const curSt = 12.0 * Math.log2(Math.max(40.0, fr.hz) / REF_F0_HZ);
      const terms = [];
      for (let idx = 0; idx < 4; idx++) {
        terms.push({
          scale: 1.0,
          weight: clamp(rel.cavityCos[idx] * 0.45, -1.2, 1.2),
          spec: { kind: "logfourier", order: idx + 1, trig: "cos" },
        });
        terms.push({
          scale: 1.0,
          weight: clamp(rel.cavitySin[idx] * 0.45, -1.2, 1.2),
          spec: { kind: "logfourier", order: idx + 1, trig: "sin" },
        });
      }
      const op = new FrameOp({
        lambda: clamp(rel.lambda, 0.72, 1.38),
        kEnv: 1.0,
        alpha: clamp(rel.dAlpha * 0.65, -0.8, 0.8),
        c0: 0.0,
        terms,
        kSigma: rel.sigmaScale.map(
          (s) => clamp(Math.pow(s, 0.55), 0.5, 1.8) * Math.exp(clamp(rel.endingBreathLogit, -0.6, 0.8) * tail),
        ),
        dSigma: [0, 0, 0, 0, 0],
        kBody: [rel.lambda, rel.lambda, rel.lambda, 1, 1, 1],
        dBody: [0, 0, 0, 0, 0, 0],
        kSt: 0,
        dSt:
          basePitchSt +
          clamp(rel.pitchRangeScale, 0.65, 1.45) * (curSt - basePitchSt) +
          rel.pitchMeanSt +
          rel.slopeSt * contourP1(tau) +
          rel.bowSt * contourP2(tau) +
          rel.endingSt * tail,
        kLevel: 1.0,
        dLevel:
          rel.levelShiftDb +
          clamp(rel.endingFeatherDb * 0.35, -3.5, 1.5) * tail +
          (role === "obstruent" ? clamp(rel.releaseGainDb * 0.35, -2.5, 1.5) : 0.0),
        kDepth: clamp(rel.depthScale, 0.5, 1.5),
        dDepth: 0.0,
      });
      out[t] = toGenesisFrame(op.apply(frameToVocalState(fr)));
    }
    i = j;
  }
  return out;
}

/**
 * Synthesize Japanese text/kana instantaneously through the sole pure-JS path:
 *   distilled `orphan.voicelaws.json` x `VesselOp` x `VesselFlowOp` x `LawBook` -> `FS01` -> `Sparkless v2` (48 kHz)
 */
export function speakGenesis(
  text = DEFAULT_SENTENCE,
  {
    laws = DEFAULT_LAWBOOK_PATH,
    lawBook = null,
    voice = null,
    vessel = null,
    voiceLaws = null,
    flow = null,
    renderer = "fs01",
    seed = 108,
  } = {},
) {
  const reqRenderer = String(renderer || "fs01").toLowerCase();
  if (reqRenderer !== "auto" && reqRenderer !== "fs01") {
    throw new Error(
      `Genesis vocalization uses exclusively FS01 + Sparkless ('fs01'). Unsupported renderer: '${renderer}'.`,
    );
  }

  const resolvedLaws = lawBook ? resolveQuickstartLawBook(lawBook) : resolveQuickstartLawBook(laws);
  const voiceGvox = (voice !== null && voice !== undefined) ? tryDecodeGvoxSpec(voice) : null;
  const lawsGvox = (voiceLaws !== null && voiceLaws !== undefined) ? tryDecodeGvoxSpec(voiceLaws) : null;
  const activeGvox = lawsGvox ?? voiceGvox;
  if (activeGvox && !activeGvox.voiceLawsAudit.ok) {
    throw new Error(`GVOX voiceLaws audit failed: ${activeGvox.voiceLawsAudit.errors.join("; ")}`);
  }
  const activeVoiceLaws = lawsGvox
    ? lawsGvox.voiceLaws
    : (voiceLaws !== null && voiceLaws !== undefined)
      ? resolveQuickstartVoiceLaws(voiceLaws)
      : (voiceGvox ? voiceGvox.voiceLaws : resolveQuickstartVoiceLaws(null));
  const anchorVessel = activeVoiceLaws.meta?.anchorVessel
    ? VesselOp.fromJSON(activeVoiceLaws.meta.anchorVessel)
    : loadDefaultVessel();
  const explicitVessel = vessel !== null && vessel !== undefined;
  const explicitNonGvoxVoice = voice !== null && voice !== undefined && !voiceGvox;
  const resolvedVessel = explicitVessel
    ? resolveQuickstartVessel(vessel)
    : explicitNonGvoxVoice
      ? resolveQuickstartVessel(voice)
      : activeGvox
        ? activeGvox.vessel
        : activeVoiceLaws.meta?.anchorVessel
          ? anchorVessel
          : resolveQuickstartVessel(DEFAULT_VESSEL_PATH);

  const lawBookAudit = auditLawBook(resolvedLaws.toJSON());
  const vesselAudit = auditVesselPrivacy(resolvedVessel.toJSON());
  if (!lawBookAudit.ok) throw new Error(`LawBook audit failed: ${lawBookAudit.errors.join("; ")}`);
  if (!vesselAudit.ok) throw new Error(`Vessel privacy audit failed: ${vesselAudit.errors.join("; ")}`);

  const isExactAnchor = vesselDistance(anchorVessel, resolvedVessel).total < 1e-6;
  const relVessel = isExactAnchor ? VesselOp.neutral() : VesselOp.relative(anchorVessel, resolvedVessel);
  const speed = clamp(Math.exp(relVessel.logSpeed), 0.55, 1.85);

  const isEmptyLaws = resolvedLaws.rules.length === 0;
  const isDefaultLaws = isDefaultLawBook(resolvedLaws);
  const useEmptyProsodyBase = resolvedLaws.metadata?.baseline === "empty_prosody";

  const reading = normalizeQuickstartText(text);
  const gen = generateWithPhonology(
    reading,
    activeVoiceLaws,
    isEmptyLaws
      ? {
          options: useEmptyProsodyBase ? "UA" : "A",
          speed,
          direction: "level",
          variants: useEmptyProsodyBase,
          link: false,
        }
      : useEmptyProsodyBase
        ? { options: "UA", speed, direction: "level", variants: true, link: false }
        : { options: "UAP", speed, direction: "auto", variants: true, link: Boolean(activeVoiceLaws.P?.link) },
  );

  const lawPlanItems = parseKanaSegments(reading);
  const trace = [];
  const activeEvents = gen.events.filter((ev) => ev.group >= 0);
  let evCursor = 0;

  for (const item of lawPlanItems) {
    if (item.kind === "pause") {
      const { op: vOp, fired } = resolvedLaws.operatorAt(_vocalDomain, item.features);
      const baseHops = item.features.isLongPause ? 31 : 19;
      const hops = Math.round(clamp((baseHops * Math.exp(vOp.dLogDur)) / speed, 4, 96));
      trace.push({
        kind: "pause",
        symbol: "_",
        hops,
        dLogDur: round5(vOp.dLogDur),
        features: item.features,
        fired,
      });
      continue;
    }
    for (const seg of item.segments) {
      const { op: vOp, fired } = resolvedLaws.operatorAt(_vocalDomain, seg.features);
      const matchedEv = activeEvents[evCursor++];
      const baseHops = matchedEv ? matchedEv.hi - matchedEv.lo : (seg.features.isNucleus ? 9 : 6);
      const hops = isEmptyLaws
        ? Math.max(2, baseHops)
        : Math.round(clamp(baseHops * Math.exp(vOp.dLogDur * 0.25), 2, 40));
      trace.push({
        kind: "seg",
        symbol: seg.symbol,
        group: item.group,
        hops,
        dSt: round5(vOp.dSt),
        dDb: round5(vOp.dDb),
        dLogDur: round5(vOp.dLogDur),
        dCoartic: round5(vOp.dCoartic),
        dAlpha: round5(vOp.dAlpha),
        dLogLam: round5(vOp.dLogLam),
        breathMix: round5(vOp.breathMix),
        features: seg.features,
        fired,
      });
    }
  }

  let frames = gen.frames;
  if (useEmptyProsodyBase && !isEmptyLaws) {
    frames = applyCustomLawDeltasToFrames(frames, LawBook.empty("vocal_operators"), resolvedLaws, lawPlanItems);
  } else if (!isDefaultLaws && !isEmptyLaws) {
    const stripStaticSpeakerShifts =
      activeVoiceLaws.meta?.source === "local_wav_adaptation" || !isExactAnchor;
    frames = applyCustomLawDeltasToFrames(frames, loadDefaultLawBook(), resolvedLaws, lawPlanItems, {
      stripStaticSpeakerShifts,
    });
  }
  if (!isExactAnchor) {
    const basePitchSt = activeVoiceLaws.meta?.medianPitchSt ?? 7.376;
    frames = applyRelativeVesselToFrames(frames, relVessel, basePitchSt);
  }
  const activeFlow = flow ? resolveVesselFlow(flow) : null;
  let flowAudit = null;
  if (activeFlow && !activeFlow.isNeutral()) {
    flowAudit = auditVesselFlowPrivacy(activeFlow.toJSON());
    if (!flowAudit.ok) {
      throw new Error(`VesselFlow privacy audit failed: ${flowAudit.errors.join("; ")}`);
    }
    const basePitchSt = activeVoiceLaws.meta?.medianPitchSt ?? 7.376;
    frames = applyFlowToFrames(frames, activeFlow, basePitchSt);
  }

  const fs01Bytes = compileFramesToFs01_132(frames, resolvedVessel, { preShaped: true, seed });
  const wav = renderFs01Sparkless(fs01Bytes, resolvedVessel, { seed });
  const mimi = evaluateMimi01(wav, SR);
  const link = measureCrossBandLink1D(wav, SR);

  return {
    text: String(text ?? DEFAULT_SENTENCE),
    reading,
    renderer: "fs01",
    sampleRate: SR,
    durationSec: round5(wav.length / SR),
    trainingSeconds: activeVoiceLaws.meta?.syntheticTrainingSeconds ?? 0,
    humanRecordingSeconds: activeVoiceLaws.meta?.humanRecordingSeconds ?? 0,
    wav,
    fs01Bytes,
    encodedBytes: fs01Bytes.byteLength,
    events: gen.events,
    trace,
    lawBook: resolvedLaws,
    lawBookAudit,
    vessel: resolvedVessel,
    vesselAudit,
    flow: activeFlow,
    flowAudit,
    metrics: {
      mimiSolo: mimi.rules.SOLO.events.length,
      revoicedMoraCount: gen.revoicedCount ?? 0,
      crossBandLink: {
        diffCosine: round5(link.diffCosine),
        status: link.status,
      },
    },
  };
}

function collectWavPaths(wavInput) {
  const inputs = Array.isArray(wavInput) ? wavInput : [wavInput];
  const files = [];
  const skipDirs = new Set([".git", "node_modules", ".venv", "__pycache__"]);

  function walk(target) {
    const full = path.resolve(String(target));
    if (!fs.existsSync(full)) {
      throw new Error(`WAV input path does not exist: ${full}`);
    }
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      const entries = fs.readdirSync(full, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
      for (const ent of entries) {
        if (skipDirs.has(ent.name)) continue;
        walk(path.join(full, ent.name));
      }
    } else if (/\.wav$/i.test(full)) {
      files.push(full);
    }
  }

  for (const inp of inputs) {
    walk(inp);
  }
  if (!files.length) {
    throw new Error("No .wav files found in input path(s).");
  }
  return files;
}

function robustMedian(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const n = sorted.length;
  if (n === 0) return 0.0;
  const mid = n >> 1;
  return n % 2 === 1 ? sorted[mid] : 0.5 * (sorted[mid - 1] + sorted[mid]);
}

function aggregateVesselsLieMedian(vessels, name) {
  if (vessels.length === 1) {
    const doc = vessels[0].toJSON();
    return new VesselOp({
      ...doc.S,
      ...doc.P,
      ...doc.U,
      ...doc.A,
      name,
      description: `Fitted genesis.vessel.v1 from 1 WAV (0 B audio stored)`,
    });
  }
  const med = (fn) => robustMedian(vessels.map(fn));
  return new VesselOp({
    lambda: Math.exp(med((v) => Math.log(Math.max(1e-4, v.lambda)))),
    dAlpha: med((v) => v.dAlpha),
    c0: med((v) => v.c0),
    cavityCos: [0, 1, 2, 3].map((i) => med((v) => v.cavityCos[i])),
    cavitySin: [0, 1, 2, 3].map((i) => med((v) => v.cavitySin[i])),
    sigmaScale: [0, 1, 2, 3, 4].map((i) => Math.exp(med((v) => Math.log(Math.max(1e-4, v.sigmaScale[i]))))),
    depthScale: Math.exp(med((v) => Math.log(Math.max(1e-4, v.depthScale)))),
    pitchRangeScale: Math.exp(med((v) => Math.log(Math.max(1e-4, v.pitchRangeScale)))),
    pitchMeanSt: med((v) => v.pitchMeanSt),
    slopeSt: med((v) => v.slopeSt),
    bowSt: med((v) => v.bowSt),
    endingSt: med((v) => v.endingSt),
    levelShiftDb: med((v) => v.levelShiftDb),
    endingFeatherDb: med((v) => v.endingFeatherDb),
    logSpeed: med((v) => v.logSpeed),
    vowelTilt: med((v) => v.vowelTilt),
    pauseScale: med((v) => v.pauseScale),
    finalLengthening: med((v) => v.finalLengthening),
    coarticulationLogit: med((v) => v.coarticulationLogit),
    releaseGainDb: med((v) => v.releaseGainDb),
    endingBreathLogit: med((v) => v.endingBreathLogit),
    name,
    description: `Robust Lie-coordinate median vessel from ${vessels.length} WAVs (0 B audio stored)`,
  });
}

function resolveClipTranscripts(wavFiles, kanaOption) {
  let explicitList = null;
  if (Array.isArray(kanaOption)) {
    explicitList = kanaOption.map((s) => String(s ?? "").trim());
  } else if (typeof kanaOption === "string" && kanaOption.trim()) {
    const raw = kanaOption.trim();
    explicitList = raw.includes("|")
      ? raw.split("|").map((s) => s.trim())
      : [raw];
  }
  return wavFiles.map((wavPath, idx) => {
    if (explicitList) {
      if (explicitList.length === 1 && wavFiles.length === 1) return explicitList[0];
      if (idx < explicitList.length && explicitList[idx]) return explicitList[idx];
    }
    const sidecar = wavPath.replace(/\.wav$/i, ".txt");
    if (fs.existsSync(sidecar)) {
      const txt = fs.readFileSync(sidecar, "utf8").trim();
      if (txt) return txt;
    }
    return null;
  });
}

const round3 = (x) => Number(Number(x).toFixed(3));

/**
 * Induce speaker-adapted dynamic utterance laws (`genesis.lawbook.v1`) from
 * aligned WAV phrase contours and episode acoustic invariants via Empirical Bayes
 * shrinkage around `default.lawbook.json` — strictly separating dynamic prosody/timing
 * laws from static speaker register (`pitchMeanSt`) and vocal-tract length (`lambda`),
 * which already reside in `voiceLaws` + `vessel`.
 */
function induceFittedUtteranceLawBook({
  voiceLaws,
  priorVoiceLaws,
  vessel,
  episodes,
  alignmentSummary,
  name,
}) {
  const nObs = Math.max(1, episodes.length);
  const w = clamp(nObs / (nObs + 1.5), 0.38, 0.88);
  const rangeScale = clamp(vessel.pitchRangeScale ?? 1.0, 0.78, 1.35);

  const epBow = episodes.length ? robustMedian(episodes.map((e) => e.target?.bowSt ?? 0.0)) : 0.0;
  const epSlope = episodes.length ? robustMedian(episodes.map((e) => e.target?.slopeSt ?? 0.0)) : 0.0;
  const epObsRelDb = episodes.length ? robustMedian(episodes.map((e) => e.target?.obsRelDb ?? -8.0)) : -8.0;
  const qEps = episodes.filter((e) => String(e.kana || "").includes("?") || String(e.kana || "").includes("？"));

  const pk = Array.isArray(voiceLaws.P?.modes?.pooled?.knots)
    ? voiceLaws.P.modes.pooled.knots.map((k) => k[0])
    : null;
  const rk = Array.isArray(voiceLaws.P?.modes?.rise?.knots)
    ? voiceLaws.P.modes.rise.knots.map((k) => k[0])
    : null;

  let knotProminence = 1.35;
  let knotDeclination = 1.95;
  if (pk && pk.length >= 13) {
    const kStart = 0.5 * (pk[0] + pk[1]);
    const kPeak = Math.max(...pk.slice(1, 9));
    const kEnd = pk[12];
    knotProminence = clamp(Math.max(0.25, kPeak - 0.5 * (kStart + kEnd)), 0.25, 3.8);
    knotDeclination = clamp(Math.max(0.55, kStart - kEnd), 0.55, 4.2);
  }

  // 1. Phrase pitch arch & declination (never inverts arch; zero static pitch_st offset)
  const archFactor = clamp(
    0.65 + 0.35 * rangeScale + 0.16 * (knotProminence - 1.35) + 0.12 * epBow,
    0.78,
    1.36,
  );
  const empArch = clamp(2.35 * archFactor, 1.80, 3.30);
  const cArch = round3(clamp((1.0 - w) * 2.35 + w * empArch, 1.85, 3.25));

  const empSlope = clamp(0.75 * knotDeclination + 0.22 * Math.max(0.0, -epSlope), 1.15, 2.95);
  const cSlope = round3(clamp((1.0 - w) * 1.95 + w * empSlope, 1.30, 2.75));

  // 2. Interrogative phrase-final pitch rise
  let empRise = clamp(4.8 * (0.55 + 0.45 * rangeScale), 3.7, 6.2);
  if (qEps.length) {
    const obsQ = robustMedian(qEps.map((e) => e.target?.qRiseSt ?? 4.8));
    const knotLift =
      rk && pk && rk.length >= 13 && pk.length >= 13
        ? Math.max(1.8, rk[12] - pk[12])
        : 2.4;
    empRise = clamp(1.1 * obsQ + 0.45 * knotLift, 3.6, 6.4);
  } else if (rk && pk && rk.length >= 13 && pk.length >= 13) {
    const knotLift = Math.max(1.5, rk[12] - pk[12]);
    empRise = clamp(2.0 * knotLift * (0.65 + 0.35 * rangeScale), 3.7, 6.2);
  }
  const cRise = round3(clamp((1.0 - w) * 4.8 + w * empRise, 3.75, 6.2));

  // 3. Subglottal effort-pitch coupling & soft phrase-final feathering
  const cEff = round3(clamp(1.45 * (0.65 + 0.35 * rangeScale), 1.05, 1.95));
  const empFeather = clamp(1.9 + 0.34 * Math.max(0.0, vessel.endingFeatherDb ?? 2.1), 1.65, 3.6);
  const cFeather = round3(clamp((1.0 - w) * 2.6 + w * empFeather, 1.75, 3.5));

  // 4. Obstruent energy balance (relative delta around vowel body, never raw -13 dB mute)
  const empObsDb = clamp(-1.5 + 0.16 * (epObsRelDb - -8.0), -2.5, -0.65);
  const cObsDb = round3(clamp((1.0 - w) * -1.5 + w * empObsDb, -2.4, -0.7));

  // 5. Obstruent release pace from aligned consonant durations vs prior
  const obsSyms = ["k", "s", "t", "p", "sh", "ch", "ts", "h", "f"];
  const obsRatios = [];
  for (const sym of obsSyms) {
    const curC = voiceLaws.U?.centres?.[sym];
    const priC = priorVoiceLaws?.U?.centres?.[sym];
    if (Number.isFinite(curC) && Number.isFinite(priC) && curC > 0 && priC > 0) {
      obsRatios.push(Math.log(curC / priC));
    }
  }
  const obsLogDelta = obsRatios.length ? robustMedian(obsRatios) : 0.0;
  const empObsDur = clamp(-0.12 + 0.55 * obsLogDelta, -0.26, -0.04);
  const cObsDur = round3(clamp((1.0 - w) * -0.12 + w * empObsDur, -0.24, -0.04));

  // 6. Phrase-final mora lengthening
  const empFinal = clamp(0.16 + 0.42 * ((vessel.finalLengthening ?? -0.057) - -0.057), 0.06, 0.32);
  const cFinal = round3(clamp((1.0 - w) * 0.16 + w * empFinal, 0.07, 0.30));

  // 7. Sentence-boundary breath pause
  const uLongRatio = Math.log(clamp((voiceLaws.U?.long ?? 31) / 31.0, 0.7, 1.45));
  const empPause = clamp(0.24 + 0.38 * (vessel.pauseScale ?? 0.0) + 0.30 * uLongRatio, 0.08, 0.44);
  const cPause = round3(clamp((1.0 - w) * 0.24 + w * empPause, 0.09, 0.42));

  // 8. Smooth vowel-to-vowel coarticulation carry
  const empCoartic = clamp(0.42 + 0.24 * ((vessel.coarticulationLogit ?? -0.583) - -0.583), 0.18, 0.78);
  const cCoartic = round3(clamp((1.0 - w) * 0.42 + w * empCoartic, 0.20, 0.75));

  // 9. Soft glottal exhale relaxation at phrase endings
  const empExhale = clamp(0.12 + 0.08 * (vessel.endingBreathLogit ?? 0.0), 0.06, 0.24);
  const cExhale = round3(clamp((1.0 - w) * 0.12 + w * empExhale, 0.06, 0.22));

  const evCommon = {
    episodes: episodes.length,
    alignedClips: alignmentSummary?.alignedClips ?? 0,
    shrinkWeight: round3(w),
  };

  return LawBook.fromJSON({
    schema: "genesis.lawbook.v1",
    domain: "vocal_operators",
    description: `Speaker-adapted symbolic utterance prosody & articulation laws for ${name} (0 B audio stored; static register & VTL separated into voiceLaws/vessel).`,
    metadata: {
      preset: "fitted_utterance",
      voice: String(name || "custom_voice"),
      episodeCount: episodes.length,
      alignedClips: alignmentSummary?.alignedClips ?? 0,
      recordingsBytes: 0,
      neuralWeightsBytes: 0,
    },
    rules: [
      {
        id: "law_01_phrase_arch",
        generator: "pitch_st",
        when: "isNucleus > 0",
        expr: `${cArch} * arch - ${cSlope} * tau`,
        hypothesis: "Speaker-adapted respiratory phrase pitch arch and declination",
        source: "observation_fit",
        evidence: {
          ...evCommon,
          knotProminenceSt: round3(knotProminence),
          knotDeclinationSt: round3(knotDeclination),
          pitchRangeScale: round3(rangeScale),
        },
      },
      {
        id: "law_02_question_rise",
        generator: "pitch_st",
        when: "isPhraseFinal > 0 && isQuestion > 0",
        expr: `${cRise}`,
        hypothesis: "Speaker-scaled interrogative phrase-final pitch rise",
        source: "observation_fit",
        evidence: { ...evCommon, questionEpisodes: qEps.length, riseSt: cRise },
      },
      {
        id: "law_03_subglottal_effort",
        generator: "level_db",
        when: "isNucleus > 0",
        expr: `${cEff} * arch - ${cFeather} * tail`,
        hypothesis: "Subglottal effort-pitch coupling and phrase-final feathering",
        source: "observation_fit",
        evidence: { ...evCommon, endingFeatherDb: round3(vessel.endingFeatherDb ?? 0.0) },
      },
      {
        id: "law_04_obstruent_tame",
        generator: "level_db",
        when: "isObstruent > 0",
        expr: `${cObsDb}`,
        hypothesis: "Speaker-adapted consonant-to-vowel energy balance",
        source: "observation_fit",
        evidence: { ...evCommon, obsRelDb: round3(epObsRelDb) },
      },
      {
        id: "law_05_obstruent_pace",
        generator: "log_dur",
        when: "isObstruent > 0",
        expr: `${cObsDur}`,
        hypothesis: "Speaker-adapted consonant release timing",
        source: "observation_fit",
        evidence: { ...evCommon, obsLogDelta: round3(obsLogDelta) },
      },
      {
        id: "law_06_final_lengthen",
        generator: "log_dur",
        when: "isPhraseFinal > 0",
        expr: `${cFinal}`,
        hypothesis: "Speaker-adapted phrase-final mora lengthening",
        source: "observation_fit",
        evidence: { ...evCommon, finalLengthening: round3(vessel.finalLengthening ?? 0.0) },
      },
      {
        id: "law_07_sentence_pause",
        generator: "log_dur",
        when: "isLongPause > 0",
        expr: `${cPause}`,
        hypothesis: "Speaker-adapted breath pause at sentence boundaries",
        source: "observation_fit",
        evidence: { ...evCommon, pauseScale: round3(vessel.pauseScale ?? 0.0) },
      },
      {
        id: "law_08_coartic_flow",
        generator: "coartic_logit",
        when: "isNucleus > 0",
        expr: `${cCoartic}`,
        hypothesis: "Speaker-adapted vowel-to-vowel coarticulation carry",
        source: "observation_fit",
        evidence: { ...evCommon, coarticulationLogit: round3(vessel.coarticulationLogit ?? 0.0) },
      },
      {
        id: "law_09_exhale_tail",
        generator: "breath_mix",
        when: "isPhraseFinal > 0",
        expr: `${cExhale} * tail`,
        hypothesis: "Speaker-adapted glottal relaxation at phrase endings",
        source: "observation_fit",
        evidence: { ...evCommon, endingBreathLogit: round3(vessel.endingBreathLogit ?? 0.0) },
      },
    ],
  });
}

/**
 * Extract or progressively refine a privacy-audited ~700 B `VesselOp`, a
 * continually adapted `{ U, A, P }` `.voicelaws.json` (via pure-JS HSMM forced
 * alignment + Empirical Bayes updates, 0 B raw audio stored), and a
 * speaker-adapted dynamic utterance `LawBook` from one or more local WAV files
 * (or directories) with ZERO HuBERT / PyWORLD / Python.
 */
export async function fitLocalVoice(
  wavInput,
  {
    kana = null,
    name = "custom_voice",
    baseVessel = null,
    baseVoiceLaws = null,
    blendWeight = null,
    rounds = 4,
    maxFullEvalsPerRound = 4,
  } = {},
) {
  void maxFullEvalsPerRound;
  const wavFiles = collectWavPaths(wavInput);
  const transcripts = resolveClipTranscripts(wavFiles, kana);
  const clipVessels = [];
  const episodes = [];
  const clips = [];
  let totalSamples48k = 0;

  for (let idx = 0; idx < wavFiles.length; idx++) {
    const wavPath = wavFiles[idx];
    const rawBytes = fs.readFileSync(wavPath);
    const decoded = decodeWav(rawBytes);
    const pcm48k = resampleTo48k(decoded.samples, decoded.sampleRate);
    if (pcm48k.length < 4800) {
      throw new Error(`Input WAV is too short (need at least 0.1s of audio): ${wavPath}`);
    }
    totalSamples48k += pcm48k.length;
    clipVessels.push(extractPersonaVessel(pcm48k, { name: `${name}_clip${idx}` }));

    const text = transcripts[idx];
    const reading = text ? normalizeQuickstartText(text) : null;
    clips.push({ pcm48k, reading });
    if (reading) {
      episodes.push(buildObservationEpisode({ id: `obs${idx}`, kana: reading, pcm: pcm48k }));
    }
  }

  let vessel = aggregateVesselsLieMedian(clipVessels, name);
  if (baseVessel !== null && baseVessel !== undefined && baseVessel !== "") {
    const prev = resolveQuickstartVessel(baseVessel);
    const defaultW = clamp(clipVessels.length / (clipVessels.length + 1), 0.1, 0.9);
    const t = blendWeight !== null && blendWeight !== undefined && Number.isFinite(Number(blendWeight))
      ? clamp(Number(blendWeight), 0.0, 1.0)
      : defaultW;
    const morphed = VesselOp.morph(prev, vessel, t);
    const doc = morphed.toJSON();
    vessel = new VesselOp({
      ...doc.S,
      ...doc.P,
      ...doc.U,
      ...doc.A,
      name,
      description: `Progressively refined vessel (${prev.name} + ${clipVessels.length} WAVs, t=${t.toFixed(2)}, 0 B audio stored)`,
    });
  }

  const vesselAudit = auditVesselPrivacy(vessel.toJSON());
  if (!vesselAudit.ok) {
    throw new Error(`Extracted vessel failed privacy audit: ${vesselAudit.errors.join("; ")}`);
  }

  const priorVoiceLaws = resolveQuickstartVoiceLaws(baseVoiceLaws);
  const priorAnchorVessel = priorVoiceLaws.meta?.anchorVessel
    ? VesselOp.fromJSON(priorVoiceLaws.meta.anchorVessel)
    : loadDefaultVessel();
  const { voiceLaws, alignmentSummary } = adaptVoiceLaws({
    baseVoiceLaws: priorVoiceLaws,
    baseAnchorVessel: priorAnchorVessel,
    targetVessel: vessel,
    clips,
    name,
  });
  const voiceLawsAudit = auditVoiceLaws(voiceLaws);
  if (!voiceLawsAudit.ok) {
    throw new Error(`Adapted voiceLaws failed audit: ${voiceLawsAudit.errors.join("; ")}`);
  }

  let lawBook = loadDefaultLawBook();
  let lawSource = "default_preset";
  if (episodes.length > 0 && rounds > 0) {
    lawBook = induceFittedUtteranceLawBook({
      voiceLaws,
      priorVoiceLaws,
      vessel,
      episodes,
      alignmentSummary,
      name,
    });
    lawSource = episodes.length >= 2 ? "observation_discovery_multi" : "observation_discovery";
  }
  const lawBookAudit = auditLawBook(lawBook.toJSON());
  if (!lawBookAudit.ok) {
    throw new Error(`Fitted LawBook failed audit: ${lawBookAudit.errors.join("; ")}`);
  }

  return {
    clipCount: wavFiles.length,
    totalDurationSec: round5(totalSamples48k / SR),
    inputDurationSec: round5(totalSamples48k / SR),
    episodeCount: episodes.length,
    vessel,
    vesselAudit,
    voiceLaws,
    voiceLawsAudit,
    alignmentSummary,
    lawBook,
    lawBookAudit,
    lawSource,
    sampleRate: SR,
  };
}

export { listDiscoveryDomains };

function createQuickstartVocalEarDomain() {
  const earDomain = createVocalLawDomain({ mode: "ear" });
  const domain = defineDomain({
    name: "vocal_operators",
    description: "Full-discharge orphan FS01 + Sparkless v2 ear discovery from empty prosody baseline",
    features: earDomain.features,
    generators: earDomain.generators,
    identityOp: earDomain.identityOp,
    composeOps: earDomain.composeOps,
    basisTemplates: earDomain.basisTemplates,
    extractStepContexts: earDomain.extractStepContexts,
    executeProgram(lawBook, kana, opts = {}) {
      return speakGenesis(kana, {
        lawBook: lawBook.withRules(lawBook.rules, { baseline: "empty_prosody" }),
        seed: opts.seed ?? 108,
      });
    },
    evaluateEpisode(lawBook, episode, opts = {}) {
      const taggedBook = lawBook.withRules(lawBook.rules, { baseline: "empty_prosody" });
      if (opts.fast) {
        return earDomain.evaluateEpisode(taggedBook, episode, { fast: true });
      }
      const earRes = earDomain.evaluateEpisode(taggedBook, episode, { fast: true });
      const synth = speakGenesis(episode.kana, { lawBook: taggedBook, seed: 108 });
      const linkPenalty = 0.35 * Math.max(0.0, 0.72 - synth.metrics.crossBandLink.diffCosine);
      const loss = earRes.loss + 2.5 * synth.metrics.mimiSolo + linkPenalty;
      return { loss, exec: earRes.exec, synth };
    },
    falsifiers: [
      {
        id: "mimi_solo_guard",
        description: "Full-discharge FS01 + Sparkless output triggers zero MIMI 0.1 SOLO events",
        check(_book, _eps, splitEval) {
          let totalSolo = 0;
          for (const r of splitEval.results) {
            if (r.synth) totalSolo += r.synth.metrics.mimiSolo;
          }
          return {
            ok: totalSolo === 0,
            reason: totalSolo === 0 ? "SOLO=0" : `Detected ${totalSolo} MIMI 0.1 SOLO events`,
            metrics: { totalSolo },
          };
        },
      },
      {
        id: "cross_band_link",
        description: "Full-discharge FS01 + Sparkless output stays COHERENT on CROSS_BAND_LINK_01",
        check(_book, _eps, splitEval) {
          for (const r of splitEval.results) {
            if (r.synth && r.synth.metrics.crossBandLink.status !== "COHERENT") {
              return {
                ok: false,
                reason: `Link status ${r.synth.metrics.crossBandLink.status} (${r.synth.metrics.crossBandLink.diffCosine})`,
              };
            }
          }
          return { ok: true, reason: "COHERENT" };
        },
      },
      {
        id: "anti_mute_cheat",
        description: "Blocks muting speech via negative nucleus level shifts",
        check(_book, _eps, splitEval) {
          for (const r of splitEval.results) {
            const nuc = (r.exec?.trace || []).filter((t) => t.kind === "seg" && t.isNucleus);
            if (!nuc.length) return { ok: false, reason: "No nucleus segments" };
            const meanDdb = nuc.reduce((a, s) => a + s.dDb, 0) / nuc.length;
            if (meanDdb < -8.0 || meanDdb > 8.0) {
              return { ok: false, reason: `Nucleus level shift ${meanDdb.toFixed(2)} dB outside [-8, 8]` };
            }
          }
          return { ok: true, reason: "Audible nucleus balance" };
        },
      },
      {
        id: "anti_hiss_cheat",
        description: "Blocks turning voice into whisper/hiss via excessive breathMix",
        check(_book, _eps, splitEval) {
          for (const r of splitEval.results) {
            const nuc = (r.exec?.trace || []).filter((t) => t.kind === "seg" && t.isNucleus);
            const meanBreath = nuc.length ? nuc.reduce((a, s) => a + s.breathMix, 0) / nuc.length : 0;
            if (meanBreath > 0.38) {
              return { ok: false, reason: `Excessive breathMix=${meanBreath.toFixed(2)}` };
            }
          }
          return { ok: true, reason: "Harmonic voice preserved" };
        },
      },
    ],
  });
  return domain;
}

/**
 * Self-discover symbolic operator laws across registered domains
 * (`vocal_operators` with `mode: "ear" | "quickstart"`, or non-vocal `coupled_oscillator`)
 * with optional loopback-only LLM proposer.
 */
export async function discoverQuickstartLaws({
  domain = "vocal_operators",
  mode = "ear",
  rounds = 4,
  maxFullEvalsPerRound = 5,
  llmEndpoint = null,
  llmModel = "local-model",
} = {}) {
  const domainName = String(domain || "vocal_operators").trim();
  let activeDomain;
  let train;
  let holdout;
  let seedLawBook = null;
  let mdlWeight = 0.004;
  let minGain = 0.01;
  let maxRules = 7;

  if (domainName === "vocal_operators" && mode === "quickstart") {
    activeDomain = createQuickstartVocalEarDomain();
    train = DEFAULT_EAR_TRAIN_KANA.map((kana, i) => ({ id: `t${i}`, kana }));
    holdout = DEFAULT_EAR_HOLDOUT_KANA.map((kana, i) => ({ id: `h${i}`, kana }));
    seedLawBook = LawBook.empty("vocal_operators").withRules([], { baseline: "empty_prosody" });
  } else if (domainName === "vocal_operators") {
    activeDomain = createVocalLawDomain({ mode });
    train = DEFAULT_EAR_TRAIN_KANA.map((kana, i) => ({ id: `t${i}`, kana }));
    holdout = DEFAULT_EAR_HOLDOUT_KANA.map((kana, i) => ({ id: `h${i}`, kana }));
  } else {
    activeDomain = createDiscoveryDomain(domainName);
    const eps = defaultEpisodesForDomain(domainName);
    train = eps.train;
    holdout = eps.holdout;
    mdlWeight = 0.002;
    minGain = 0.008;
    maxRules = 6;
  }

  const proposer = llmEndpoint
    ? new LoopbackLlmProposer({
        endpoint: llmEndpoint,
        model: llmModel,
        includeAlgebraicFallback: true,
      })
    : new AlgebraicProposer({ topK: domainName === "coupled_oscillator" ? 6 : 5 });

  const engine = new GenesisDiscoveryEngine({
    domain: activeDomain,
    proposer,
    mdlWeight,
    minGain,
    maxRules,
  });
  return engine.discover({
    train,
    holdout,
    seedLawBook,
    rounds,
    maxFullEvalsPerRound,
  });
}

/**
 * Execute any audited `genesis.lawbook.v1` JSON file or `LawBook` instance
 * across vocal (`speakGenesis`) or non-vocal (`coupled_oscillator`) domains.
 */
export function executeLawBookProgram(lawBookSpec, input = null) {
  const lawBook = lawBookSpec instanceof LawBook
    ? lawBookSpec
    : typeof lawBookSpec === "string"
      ? LawBook.fromJSON(JSON.parse(fs.readFileSync(path.resolve(lawBookSpec), "utf8")))
      : LawBook.fromJSON(lawBookSpec);

  if (lawBook.domain === "vocal_operators") {
    const text = input || DEFAULT_SENTENCE;
    const res = speakGenesis(text, { lawBook });
    return {
      domain: lawBook.domain,
      text: res.text,
      reading: res.reading,
      durationSec: res.durationSec,
      ruleCount: lawBook.rules.length,
      metrics: res.metrics,
      trace: res.trace,
    };
  }

  const domain = createDiscoveryDomain(lawBook.domain);
  const episode = input && typeof input === "object" ? input : DEFAULT_DYNAMICS_HOLDOUT_EPISODES[0];
  const exec = domain.executeProgram(lawBook, episode, { fast: false });
  return {
    domain: lawBook.domain,
    episode: episode.id || "holdout",
    ruleCount: lawBook.rules.length,
    loss: round5(exec.loss),
    energy: exec.energy,
    maxForce: exec.maxForce,
    maxJerk: exec.maxJerk,
    maxSway: exec.maxSway,
    finalErr: exec.finalErr,
    finalSway: exec.finalSway,
    trace: exec.trace,
  };
}
