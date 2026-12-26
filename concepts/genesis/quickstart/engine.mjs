/**
 * Unified Instant-Speak Engine combining:
 *   - Default Crisp Crystal Voice (`orphan`: `orphan.vessel.json` + `orphan_crystal.mjs`, rate 1.05, 48 kHz)
 *   - Articulatory Operators (`TrajectoryOp.fromKana` — 7-knot VOT stops, devoicing, coarticulation)
 *   - Symbolic Law Execution (`genesis.lawbook.v1` — explicit causal prosody, timing, effort, breath laws)
 *   - Persona Vessel Lie Group (`genesis.vessel.v1` — ~600 B 30-param cavity/air/rhythm vessel)
 *   - Triple Projections (`crystal` 48 kHz KOE1, `FS01/132 + Sparkless` 48 kHz, or `AKINA DM02` 8-byte score)
 *
 * Zero recordings. Zero HuBERT. Zero PyWORLD. Zero neural weights.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decodeWav } from "../../../src/wav.mjs";
import { evaluateMimi01 } from "../../../src/mimi_audit.mjs";
import { measureCrossBandLink1D } from "../../../src/cross_band_link.mjs";
import {
  BUILT_IN_VESSELS,
  FrameOp,
  SR,
  TrajectoryOp,
  VesselOp,
  auditVesselPrivacy,
  buildTrajectoryFromVesselPlan,
  composeOps,
  extractPersonaVessel,
  logitShift,
  projectAkinaDm02,
  projectFs01_132,
  renderAkinaNeon,
  renderSparkless132,
  resampleTo48k,
  resolveVessel,
} from "../operators/index.mjs";
import {
  AlgebraicProposer,
  DEFAULT_EAR_HOLDOUT_KANA,
  DEFAULT_EAR_TRAIN_KANA,
  GenesisDiscoveryEngine,
  LawBook,
  LoopbackLlmProposer,
  auditLawBook,
  buildObservationEpisode,
  createVocalLawDomain,
  parseKanaSegments,
} from "../discovery/index.mjs";
import {
  ORPHAN_PROFILE,
  parseKoe1Bytes,
  renderOrphanCrystal48k,
  scoreOrphanKoe1,
} from "./orphan_crystal.mjs";
import { DEFAULT_SENTENCE, normalizeQuickstartText } from "./reading.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PRESET_DIR = path.join(__dirname, "presets");
export const DEFAULT_LAWBOOK_PATH = path.join(PRESET_DIR, "default.lawbook.json");
export const DEFAULT_VESSEL_PATH = path.join(PRESET_DIR, "orphan.vessel.json");
export const HIDAMARI_VESSEL_PATH = path.join(PRESET_DIR, "hidamari.vessel.json");

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const round5 = (x) => Number(Number(x).toFixed(5));

const _vocalDomain = createVocalLawDomain({ mode: "ear" });
let _defaultLawSig = null;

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

function buildCrystalTraceAndMods(reading, resolvedLaws, nFrames) {
  const lawPlanItems = parseKanaSegments(reading);
  const trace = [];
  const weights = [];
  const rawMods = [];

  for (const item of lawPlanItems) {
    if (item.kind === "pause") {
      const { op: vOp, fired } = resolvedLaws.operatorAt(_vocalDomain, item.features);
      const baseHops = item.features.isLongPause ? 40 : 18;
      const hops = Math.round(clamp(baseHops * Math.exp(vOp.dLogDur), 4, 96));
      trace.push({
        kind: "pause",
        symbol: "_",
        hops,
        dLogDur: round5(vOp.dLogDur),
        features: item.features,
        fired,
      });
      weights.push(hops);
      rawMods.push({ dSt: 0, dDb: 0, dAlpha: 0, breathMix: 0 });
      continue;
    }
    for (const seg of item.segments) {
      const { op: vOp, fired } = resolvedLaws.operatorAt(_vocalDomain, seg.features);
      const baseHops = seg.features.isNucleus ? 10 : 6;
      const hops = Math.round(clamp(baseHops * Math.exp(vOp.dLogDur), 2, 36));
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
      weights.push(hops);
      rawMods.push({
        dSt: vOp.dSt,
        dDb: vOp.dDb,
        dAlpha: vOp.dAlpha,
        breathMix: vOp.breathMix,
      });
    }
  }

  const totalW = weights.reduce((s, w) => s + w, 0) || 1;
  const frameMods = new Array(nFrames);
  let cursor = 0;
  for (let i = 0; i < weights.length && cursor < nFrames; i++) {
    const end = i === weights.length - 1
      ? nFrames
      : Math.min(nFrames, Math.round((weights.slice(0, i + 1).reduce((s, w) => s + w, 0) / totalW) * nFrames));
    for (let f = cursor; f < end; f++) frameMods[f] = rawMods[i];
    cursor = end;
  }
  while (cursor < nFrames) {
    frameMods[cursor++] = { dSt: 0, dDb: 0, dAlpha: 0, breathMix: 0 };
  }
  return { trace, frameMods };
}

/**
 * Synthesize Japanese text/kana instantaneously using:
 *   - Default (`renderer: "auto"` + `orphan` vessel): crisp 48 kHz `crystal` KOE1 renderer
 *   - Otherwise (`fs01` or `dm02`): `LawBook` x `TrajectoryOp` x `VesselOp`
 */
export function speakGenesis(
  text = DEFAULT_SENTENCE,
  {
    laws = DEFAULT_LAWBOOK_PATH,
    lawBook = null,
    voice = null,
    vessel = null,
    renderer = "auto",
    seed = 108,
  } = {},
) {
  const resolvedLaws = lawBook ? resolveQuickstartLawBook(lawBook) : resolveQuickstartLawBook(laws);
  const voiceSpec = vessel ? vessel : (voice !== null && voice !== undefined ? voice : DEFAULT_VESSEL_PATH);
  const resolvedVessel = resolveQuickstartVessel(voiceSpec);
  const lawBookAudit = auditLawBook(resolvedLaws.toJSON());
  const vesselAudit = auditVesselPrivacy(resolvedVessel.toJSON());
  if (!lawBookAudit.ok) throw new Error(`LawBook audit failed: ${lawBookAudit.errors.join("; ")}`);
  if (!vesselAudit.ok) throw new Error(`Vessel privacy audit failed: ${vesselAudit.errors.join("; ")}`);

  const reading = normalizeQuickstartText(text);
  const reqRenderer = String(renderer || "auto").toLowerCase();
  const isOrphanVoice =
    resolvedVessel.name === "orphan" ||
    (typeof voice === "string" && voice.includes("orphan"));
  const chosenRenderer = reqRenderer === "auto"
    ? (isOrphanVoice ? "crystal" : "fs01")
    : reqRenderer;

  if (chosenRenderer === "crystal") {
    const rawRate = Math.exp(resolvedVessel.logSpeed);
    const rate = Math.abs(rawRate - ORPHAN_PROFILE.recommendedRate) < 1e-3
      ? ORPHAN_PROFILE.recommendedRate
      : clamp(rawRate, 0.65, 1.6);
    const koeBytes = scoreOrphanKoe1(reading, rate);
    const parsed = parseKoe1Bytes(koeBytes);
    const { trace, frameMods } = buildCrystalTraceAndMods(reading, resolvedLaws, parsed.nFrames);
    const isEmptyLaws = resolvedLaws.rules.length === 0;
    const isStdLaws = isDefaultLawBook(resolvedLaws);
    const isExactOrphan = resolvedVessel.name === "orphan" && isStdLaws;

    let overrides = {};
    if (isEmptyLaws) {
      overrides = {
        pitchSt: resolvedVessel.pitchMeanSt,
        iqrScale: resolvedVessel.pitchRangeScale,
        f2Scale: resolvedVessel.lambda,
        smileEndSt: 0.0,
        adductionCoupling: 0.0,
        hystGainPerSt: 0.0,
      };
    } else if (!isExactOrphan) {
      overrides = {
        pitchSt: resolvedVessel.pitchMeanSt,
        iqrScale: resolvedVessel.pitchRangeScale,
        f2Scale: resolvedVessel.lambda,
        smileEndSt: Math.max(0.0, resolvedVessel.endingSt),
        frameMods: isStdLaws ? null : frameMods,
      };
    }

    const out = renderOrphanCrystal48k(koeBytes, overrides);
    const wav = out.samples;
    const mimi = evaluateMimi01(wav, SR);
    const link = measureCrossBandLink1D(wav, SR);

    return {
      text: String(text ?? DEFAULT_SENTENCE),
      reading,
      renderer: "crystal",
      sampleRate: SR,
      durationSec: round5(wav.length / SR),
      wav,
      encodedBytes: koeBytes.byteLength,
      events: parsed.frames.length,
      trace,
      lawBook: resolvedLaws,
      lawBookAudit,
      vessel: resolvedVessel,
      vesselAudit,
      metrics: {
        mimiSolo: mimi.rules.SOLO.events.length,
        crossBandLink: {
          diffCosine: round5(link.diffCosine),
          status: link.status,
        },
      },
    };
  }

  const baseTraj = TrajectoryOp.fromKana(reading, { variants: true });
  const lawPlanItems = parseKanaSegments(reading);
  const trace = [];

  let cursor = 0;
  const nextItems = baseTraj._vesselPlan.items.map((item) => {
    if (item.kind === "pause") {
      if (item.isEdgePad) return item;
      const lawPause = lawPlanItems[cursor++];
      if (lawPause && lawPause.kind === "pause") {
        const { op: vOp, fired } = resolvedLaws.operatorAt(_vocalDomain, lawPause.features);
        const scaledHops = clamp(item.exactHops * Math.exp(vOp.dLogDur), 4, 96);
        trace.push({
          kind: "pause",
          symbol: "_",
          hops: Math.round(scaledHops),
          dLogDur: round5(vOp.dLogDur),
          features: lawPause.features,
          fired,
        });
        return { ...item, exactHops: scaledHops };
      }
      return item;
    }

    const lawPhrase = lawPlanItems[cursor++];
    const nextSegments = item.segments.map((seg, idx) => {
      const lawSeg = lawPhrase?.kind === "phrase" ? lawPhrase.segments[idx] : null;
      if (!lawSeg) {
        return { ...seg, postOpFn: () => FrameOp.identity() };
      }
      const { op: vOp, fired } = resolvedLaws.operatorAt(_vocalDomain, lawSeg.features);
      const lawOp = buildLawFrameOp(vOp);
      const prevCarryFn = seg.carryFn;
      const scaledHops = clamp(seg.exactHops * Math.exp(vOp.dLogDur), seg.minHops ?? 2, 36);
      trace.push({
        kind: "seg",
        symbol: seg.symbol,
        group: item.group,
        hops: Math.round(scaledHops),
        dSt: round5(vOp.dSt),
        dDb: round5(vOp.dDb),
        dLogDur: round5(vOp.dLogDur),
        dCoartic: round5(vOp.dCoartic),
        dAlpha: round5(vOp.dAlpha),
        dLogLam: round5(vOp.dLogLam),
        breathMix: round5(vOp.breathMix),
        features: lawSeg.features,
        fired,
      });
      return {
        ...seg,
        exactHops: scaledHops,
        carryFn: (u) => (Math.abs(vOp.dCoartic) > 1e-9 ? logitShift(prevCarryFn(u), vOp.dCoartic) : prevCarryFn(u)),
        postOpFn: () => lawOp,
      };
    });
    return { ...item, segments: nextSegments };
  });

  const lawTraj = buildTrajectoryFromVesselPlan(
    { items: nextItems },
    baseTraj.ops.concat([{ kind: "lawBook", rules: resolvedLaws.rules.length }]),
  );
  const fullTraj = lawTraj.through(resolvedVessel);
  const { frames, events } = fullTraj.toGenesisFrames();

  let wav;
  let encodedBytes;
  if (chosenRenderer === "dm02") {
    const dm02 = projectAkinaDm02(frames);
    const neonOut = renderAkinaNeon(dm02);
    wav = neonOut.full ?? neonOut;
    encodedBytes = dm02.bytes?.byteLength ?? dm02.byteLength ?? dm02.length ?? 0;
  } else if (chosenRenderer === "fs01") {
    const fs01 = projectFs01_132(frames);
    wav = renderSparkless132(fs01, { seed });
    encodedBytes = fs01.byteLength ?? fs01.length ?? 0;
  } else {
    throw new Error(`Unsupported renderer '${renderer}'. Use 'auto', 'crystal', 'fs01', or 'dm02'.`);
  }

  const mimi = evaluateMimi01(wav, SR);
  const link = measureCrossBandLink1D(wav, SR);

  return {
    text: String(text ?? DEFAULT_SENTENCE),
    reading,
    renderer: chosenRenderer,
    sampleRate: SR,
    durationSec: round5(wav.length / SR),
    wav,
    encodedBytes,
    events,
    trace,
    lawBook: resolvedLaws,
    lawBookAudit,
    vessel: resolvedVessel,
    vesselAudit,
    metrics: {
      mimiSolo: mimi.rules.SOLO.events.length,
      crossBandLink: {
        diffCosine: round5(link.diffCosine),
        status: link.status,
      },
    },
  };
}

/**
 * Extract a privacy-audited ~600 B `VesselOp` (and optionally a non-parrot
 * `LawBook`) directly from a local WAV file with ZERO HuBERT / PyWORLD / Python.
 */
export async function fitLocalVoice(
  wavPath,
  {
    kana = null,
    name = "custom_voice",
    rounds = 4,
    maxFullEvalsPerRound = 4,
  } = {},
) {
  const rawBytes = fs.readFileSync(path.resolve(wavPath));
  const decoded = decodeWav(rawBytes);
  const pcm48k = resampleTo48k(decoded.samples, decoded.sampleRate);
  if (pcm48k.length < 4800) {
    throw new Error("Input WAV is too short (need at least 0.1s of audio).");
  }

  const vessel = extractPersonaVessel(pcm48k, { name });
  const vesselAudit = auditVesselPrivacy(vessel.toJSON());
  if (!vesselAudit.ok) {
    throw new Error(`Extracted vessel failed privacy audit: ${vesselAudit.errors.join("; ")}`);
  }

  let lawBook = loadDefaultLawBook();
  let lawSource = "default_preset";
  if (kana && String(kana).trim()) {
    const reading = normalizeQuickstartText(kana);
    const ep = buildObservationEpisode({ id: "obs0", kana: reading, pcm: pcm48k });
    const obsDomain = createVocalLawDomain({ mode: "observation" });
    const engine = new GenesisDiscoveryEngine({
      domain: obsDomain,
      proposer: new AlgebraicProposer({ topK: 4 }),
      mdlWeight: 0.004,
      minGain: 0.01,
      maxRules: 6,
    });
    const res = await engine.discover({
      train: [ep],
      holdout: [ep],
      rounds,
      maxFullEvalsPerRound,
    });
    if (res.lawBook.rules.length >= 1) {
      lawBook = res.lawBook;
      lawSource = "observation_discovery";
    }
  }
  const lawBookAudit = auditLawBook(lawBook.toJSON());
  if (!lawBookAudit.ok) {
    throw new Error(`Fitted LawBook failed audit: ${lawBookAudit.errors.join("; ")}`);
  }

  return {
    vessel,
    vesselAudit,
    lawBook,
    lawBookAudit,
    lawSource,
    sampleRate: SR,
    inputDurationSec: round5(pcm48k.length / SR),
  };
}

/**
 * Self-discover symbolic vocal laws from a flat robotic metronome baseline
 * using the 5-gate Anti-Goodhart sieve (with optional loopback-only LLM proposer).
 */
export async function discoverQuickstartLaws({
  mode = "ear",
  rounds = 4,
  maxFullEvalsPerRound = 4,
  llmEndpoint = null,
  llmModel = "local-model",
} = {}) {
  const domain = createVocalLawDomain({ mode });
  const proposer = llmEndpoint
    ? new LoopbackLlmProposer({
        endpoint: llmEndpoint,
        model: llmModel,
        includeAlgebraicFallback: true,
      })
    : new AlgebraicProposer({ topK: 5 });

  const engine = new GenesisDiscoveryEngine({
    domain,
    proposer,
    mdlWeight: 0.004,
    minGain: 0.01,
    maxRules: 7,
  });
  return engine.discover({
    train: DEFAULT_EAR_TRAIN_KANA.map((kana, i) => ({ id: `t${i}`, kana })),
    holdout: DEFAULT_EAR_HOLDOUT_KANA.map((kana, i) => ({ id: `h${i}`, kana })),
    rounds,
    maxFullEvalsPerRound,
  });
}
