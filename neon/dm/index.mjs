/**
 * neon/dm/index.mjs — DM01 Countdown Revival Unified Entry Point (DM10 -> DM06 Verified)
 *
 * Three-stage orthogonal architecture:
 *   Text / Segments -> Continuous ODEs (Eq. 4.1-4.3) -> DM (12 B / 10 ms, lambda = 1.0)
 *                   -> Phi_canon (analytic VocalState) -> VesselOp (exact invertible 31-DOF Lie group)
 *                   -> FS01/132 -> unmodified Sparkless v2 -> 48 kHz PCM
 */

import { DM12_HOP, DM12_SR, decodeDm12, encodeDm12, formatAkina12, parseAkina12 } from "./format12.mjs";
import { DYNAMICS_PARAMS, computeTurbulenceDrive, integrateDmTrajectory, simulateDmTrajectory } from "./dynamics.mjs";
import { dmRowToCanonicalState, dmToCanonicalStates } from "./canon_map.mjs";
import {
  BUILT_IN_VESSELS,
  VESSEL_SCHEMA,
  VesselOp,
  applyVesselExact,
  auditVesselPrivacy,
  resolveVessel,
  statesToGenesisFrames,
  vesselExp,
  vesselLog,
} from "./vessel.mjs";
import { auditEnergyConservation, partitionFramePower, projectFs01_132, renderSparkless132 } from "./fs01.mjs";
import { DM_PHONEMES, planJapaneseSegments, resolveDmFromJapanese, segmentsToTargets } from "./planner.mjs";
import { listLangs, planLanguageSegments } from "./langs/index.mjs";
import { dm02RowsToDm12 } from "./same_plan.mjs";

export const DM_RANK = "DM06";
export const DM_SR = DM12_SR;
export const DM_HOP = DM12_HOP;

/**
 * Render a speaker-neutral 12 B DM binary packet (or .akina text) through a VesselOp
 * into FS01/132 bytes and 48 kHz PCM via unmodified Sparkless v2.
 */
export function renderDmBytes(dmInput, opts = {}) {
  const dmBytes = typeof dmInput === "string" ? parseAkina12(dmInput) : dmInput;
  const vessel = resolveVessel(opts.vessel ?? "neutral");
  const { states: canonicalStates, roles } = dmToCanonicalStates(dmBytes);
  const transformedStates = applyVesselExact(canonicalStates, roles, vessel, {
    causalOnly: Boolean(opts.causalOnly),
  });
  const frames = statesToGenesisFrames(transformedStates);
  const fs01 = projectFs01_132(frames, {
    disperseHighPhase: opts.disperseHighPhase ?? true,
  });
  const defaultDepth = Math.max(0.10, Math.min(0.72, 0.42 * vessel.depthScale));
  const defaultBreathSwing = opts.causalOnly ? null : 1.2;
  const pcm = renderSparkless132(fs01, {
    seed: opts.seed ?? 108,
    glottalDepth: opts.glottalDepth ?? defaultDepth,
    plosiveGuard: opts.plosiveGuard ?? false,
    fricativeGuard: opts.fricativeGuard ?? true,
    residualScale: opts.residualScale ?? 0.92,
    connectHarmonics: opts.connectHarmonics ?? !opts.causalOnly,
    interiorBreathSwingDb: opts.interiorBreathSwingDb !== undefined ? opts.interiorBreathSwingDb : defaultBreathSwing,
    ...(opts.fricativeFrames !== undefined ? { fricativeFrames: opts.fricativeFrames } : {}),
  });
  return { dmBytes, fs01, pcm, sr: DM_SR, hop: DM_HOP, vessel, canonicalStates, transformedStates, frames };
}

/**
 * Synthesize Japanese text through the full DM10->DM06 speaker-neutral pipeline.
 */
export function synthesizeDm(text, opts = {}) {
  const vessel = resolveVessel(opts.vessel ?? "neutral");
  const speed = (opts.speed ?? 1) * Math.exp(vessel.logSpeed);
  const planOpts = {
    ...opts,
    speed,
    pauseScale: opts.pauseScale ?? vessel.pauseScale,
    finalLengthening: opts.finalLengthening ?? vessel.finalLengthening,
  };
  const segments = planLanguageSegments(opts.lang ?? "ja", text, planOpts);
  const targets = segmentsToTargets(segments, planOpts);
  const dmBytes = encodeDm12(integrateDmTrajectory(targets, planOpts.dynamics));
  return renderDmBytes(dmBytes, { ...opts, vessel });
}

/**
 * Synthesize arbitrary multilingual IPA gesture segments through the exact same kernel.
 */
export function synthesizeDmSegments(segments, opts = {}) {
  const vessel = resolveVessel(opts.vessel ?? "neutral");
  const targets = segmentsToTargets(segments, opts);
  const dmBytes = simulateDmTrajectory(targets, opts.dynamics);
  return renderDmBytes(dmBytes, { ...opts, vessel });
}

export {
  DM12_SR,
  DM12_HOP,
  encodeDm12,
  decodeDm12,
  formatAkina12,
  parseAkina12,
  DYNAMICS_PARAMS,
  computeTurbulenceDrive,
  integrateDmTrajectory,
  simulateDmTrajectory,
  dmRowToCanonicalState,
  dmToCanonicalStates,
  VESSEL_SCHEMA,
  VesselOp,
  BUILT_IN_VESSELS,
  resolveVessel,
  auditVesselPrivacy,
  applyVesselExact,
  statesToGenesisFrames,
  vesselLog,
  vesselExp,
  auditEnergyConservation,
  partitionFramePower,
  projectFs01_132,
  renderSparkless132,
  DM_PHONEMES,
  planJapaneseSegments,
  segmentsToTargets,
  resolveDmFromJapanese,
  dm02RowsToDm12,
  listLangs,
  planLanguageSegments,
};
