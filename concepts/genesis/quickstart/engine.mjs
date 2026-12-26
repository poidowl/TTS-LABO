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
  auditVesselPrivacy,
  composeOps,
  contourP1,
  contourP2,
  endingTailBasis,
  extractPersonaVessel,
  resampleTo48k,
  resolveVessel,
  toGenesisFrame,
  vesselDistance,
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
  compileFramesToFs01_132,
  renderFs01Sparkless,
} from "./fs01_vocalizer.mjs";
import {
  adaptVoiceLaws,
  auditVoiceLaws,
} from "./voicelaws_fit.mjs";
import { DEFAULT_SENTENCE, normalizeQuickstartText } from "./reading.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PRESET_DIR = path.join(__dirname, "presets");
export const DEFAULT_VOICELAWS_PATH = path.join(PRESET_DIR, "orphan.voicelaws.json");
export const DEFAULT_LAWBOOK_PATH = path.join(PRESET_DIR, "default.lawbook.json");
export const DEFAULT_VESSEL_PATH = path.join(PRESET_DIR, "orphan.vessel.json");
export const HIDAMARI_VESSEL_PATH = path.join(PRESET_DIR, "hidamari.vessel.json");

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const round5 = (x) => Number(Number(x).toFixed(5));

const _vocalDomain = createVocalLawDomain({ mode: "ear" });
let _cachedDefaultVoiceLaws = null;
let _defaultLawSig = null;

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

function applyCustomLawDeltasToFrames(frames, defaultLaws, customLaws, lawPlanItems) {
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
        dSt: b.dSt - a.dSt,
        dDb: b.dDb - a.dDb,
        dAlpha: b.dAlpha - a.dAlpha,
        dLogLam: b.dLogLam - a.dLogLam,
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

/**
 * Synthesize Japanese text/kana instantaneously through the sole pure-JS path:
 *   distilled `orphan.voicelaws.json` x `VesselOp` x `LawBook` -> `FS01` -> `Sparkless v2` (48 kHz)
 */
export function speakGenesis(
  text = DEFAULT_SENTENCE,
  {
    laws = DEFAULT_LAWBOOK_PATH,
    lawBook = null,
    voice = null,
    vessel = null,
    voiceLaws = null,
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
  const activeVoiceLaws = resolveQuickstartVoiceLaws(voiceLaws);
  const anchorVessel = activeVoiceLaws.meta?.anchorVessel
    ? VesselOp.fromJSON(activeVoiceLaws.meta.anchorVessel)
    : loadDefaultVessel();
  const explicitVoiceGiven = vessel !== null || (voice !== null && voice !== undefined);
  const voiceSpec = vessel ? vessel : (voice !== null && voice !== undefined ? voice : DEFAULT_VESSEL_PATH);
  const resolvedVessel = !explicitVoiceGiven && activeVoiceLaws.meta?.anchorVessel
    ? anchorVessel
    : resolveQuickstartVessel(voiceSpec);

  const lawBookAudit = auditLawBook(resolvedLaws.toJSON());
  const vesselAudit = auditVesselPrivacy(resolvedVessel.toJSON());
  if (!lawBookAudit.ok) throw new Error(`LawBook audit failed: ${lawBookAudit.errors.join("; ")}`);
  if (!vesselAudit.ok) throw new Error(`Vessel privacy audit failed: ${vesselAudit.errors.join("; ")}`);

  const isExactAnchor = vesselDistance(anchorVessel, resolvedVessel).total < 1e-6;
  const relVessel = isExactAnchor ? VesselOp.neutral() : VesselOp.relative(anchorVessel, resolvedVessel);
  const speed = clamp(Math.exp(relVessel.logSpeed), 0.55, 1.85);

  const isEmptyLaws = resolvedLaws.rules.length === 0;
  const isDefaultLaws = isDefaultLawBook(resolvedLaws);

  const reading = normalizeQuickstartText(text);
  const gen = generateWithPhonology(
    reading,
    activeVoiceLaws,
    isEmptyLaws
      ? { options: "A", speed, direction: "level", variants: false, link: false }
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
  if (!isDefaultLaws && !isEmptyLaws) {
    frames = applyCustomLawDeltasToFrames(frames, loadDefaultLawBook(), resolvedLaws, lawPlanItems);
  }
  if (!isExactAnchor) {
    const basePitchSt = activeVoiceLaws.meta?.medianPitchSt ?? 7.376;
    frames = applyRelativeVesselToFrames(frames, relVessel, basePitchSt);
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

/**
 * Extract or progressively refine a privacy-audited ~700 B `VesselOp`, a
 * continually adapted `{ U, A, P }` `.voicelaws.json` (via pure-JS HSMM forced
 * alignment + Empirical Bayes updates, 0 B raw audio stored), and optionally a
 * non-parrot `LawBook` from one or more local WAV files (or directories) with
 * ZERO HuBERT / PyWORLD / Python.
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
    let trainEps;
    let holdoutEps;
    if (episodes.length === 1) {
      trainEps = [episodes[0]];
      holdoutEps = [episodes[0]];
    } else if (episodes.length === 2) {
      trainEps = [episodes[0]];
      holdoutEps = [episodes[1]];
    } else {
      trainEps = [];
      holdoutEps = [];
      episodes.forEach((ep, i) => {
        if (i % 3 === 2) holdoutEps.push(ep);
        else trainEps.push(ep);
      });
    }

    const obsDomain = createVocalLawDomain({ mode: "observation" });
    const engine = new GenesisDiscoveryEngine({
      domain: obsDomain,
      proposer: new AlgebraicProposer({ topK: 4 }),
      mdlWeight: 0.004,
      minGain: 0.01,
      maxRules: Math.min(14, 5 + episodes.length),
    });
    const res = await engine.discover({
      train: trainEps,
      holdout: holdoutEps,
      rounds,
      maxFullEvalsPerRound,
    });
    if (res.lawBook.rules.length >= 1) {
      lawBook = res.lawBook;
      lawSource = episodes.length >= 2 ? "observation_discovery_multi" : "observation_discovery";
    }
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
