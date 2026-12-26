/**
 * Unified Instant-Speak Engine combining:
 *   - Articulatory Operators (`TrajectoryOp.fromKana` — 7-knot VOT stops, devoicing, coarticulation)
 *   - Symbolic Law Execution (`genesis.lawbook.v1` — explicit causal prosody, timing, effort, breath laws)
 *   - Persona Vessel Lie Group (`genesis.vessel.v1` — ~600 B 30-param cavity/air/rhythm vessel)
 *   - Dual Projections (`FS01/132 + Sparkless` 48 kHz or `AKINA DM02` 8-byte score)
 *
 * Zero recordings. Zero HuBERT. Zero PyWORLD. Zero external dependencies.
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
import { DEFAULT_SENTENCE, normalizeQuickstartText } from "./reading.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PRESET_DIR = path.join(__dirname, "presets");
export const DEFAULT_LAWBOOK_PATH = path.join(PRESET_DIR, "default.lawbook.json");
export const DEFAULT_VESSEL_PATH = path.join(PRESET_DIR, "hidamari.vessel.json");

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const round5 = (x) => Number(Number(x).toFixed(5));

const _vocalDomain = createVocalLawDomain({ mode: "ear" });

export function loadDefaultLawBook() {
  const doc = JSON.parse(fs.readFileSync(DEFAULT_LAWBOOK_PATH, "utf8"));
  return LawBook.fromJSON(doc);
}

export function loadDefaultVessel() {
  const doc = JSON.parse(fs.readFileSync(DEFAULT_VESSEL_PATH, "utf8"));
  return VesselOp.fromJSON(doc);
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

export function resolveQuickstartVessel(spec = DEFAULT_VESSEL_PATH) {
  if (spec instanceof VesselOp) return spec;
  if (spec && typeof spec === "object") return VesselOp.fromJSON(spec);
  const s = String(spec ?? "default").trim();
  if (!s || s === "default" || s === "hidamari_quickstart") return loadDefaultVessel();
  if (Object.hasOwn(BUILT_IN_VESSELS, s) || s.includes("+") || s.includes(":")) {
    return resolveVessel(s);
  }
  const full = path.resolve(s);
  if (fs.existsSync(full)) {
    const doc = JSON.parse(fs.readFileSync(full, "utf8"));
    return VesselOp.fromJSON(doc);
  }
  return resolveVessel(s);
}

export function listBuiltinVoices() {
  const entries = [loadDefaultVessel(), ...Object.values(BUILT_IN_VESSELS)];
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

/**
 * Synthesize Japanese text/kana instantaneously using:
 *   LawBook (`genesis.lawbook.v1`) x Articulatory Base (`TrajectoryOp`) x Persona (`VesselOp`).
 *
 * Replaces `TrajectoryOp.fromKana`'s static prosody so `lawBook` is the single
 * causal authority for pitch contour, phrase-final lengthening, effort coupling,
 * pause scaling, coarticulation logit shift, tilt, VTL, and breathiness.
 */
export function speakGenesis(
  text = DEFAULT_SENTENCE,
  {
    laws = DEFAULT_LAWBOOK_PATH,
    lawBook = null,
    voice = DEFAULT_VESSEL_PATH,
    vessel = null,
    renderer = "fs01",
    seed = 108,
  } = {},
) {
  const resolvedLaws = lawBook ? resolveQuickstartLawBook(lawBook) : resolveQuickstartLawBook(laws);
  const resolvedVessel = vessel ? resolveQuickstartVessel(vessel) : resolveQuickstartVessel(voice);
  const lawBookAudit = auditLawBook(resolvedLaws.toJSON());
  const vesselAudit = auditVesselPrivacy(resolvedVessel.toJSON());
  if (!lawBookAudit.ok) throw new Error(`LawBook audit failed: ${lawBookAudit.errors.join("; ")}`);
  if (!vesselAudit.ok) throw new Error(`Vessel privacy audit failed: ${vesselAudit.errors.join("; ")}`);

  const reading = normalizeQuickstartText(text);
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

  const chosenRenderer = String(renderer || "fs01").toLowerCase();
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
    throw new Error(`Unsupported renderer '${renderer}'. Use 'fs01' or 'dm02'.`);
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
