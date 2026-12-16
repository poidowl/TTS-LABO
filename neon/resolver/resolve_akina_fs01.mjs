/**
 * neon/resolver/resolve_akina_fs01.mjs
 *
 * Akina Direct FS01 Resolver — End-to-End Japanese Kana -> Standard 52 B/hop FS01 -> 48 kHz PCM.
 *
 * Zero intermediate WAV rendering. Zero FFT greedy re-encoding.
 * Uses solo02.mjs + bakeCompleteAkina for natural Japanese mora/F0 articulation,
 * compiles directly to standard 52 B/hop FS01 bytes via untouched neon/fs01/fs01_codec.mjs
 * (SHA256 preserved for Astra timing.py), and plays via Sparkless Glottal-Locked decoding.
 */

import { performance } from "node:perf_hooks";
import { synthSolo02 } from "../../src/engines/solo02.mjs";
import { bakeCompleteAkina } from "../solo02_kawaii/complete_akina.mjs";
import {
  FS01_SR,
  FS01_HOP,
  buildFs01Bytes,
  decodeFs01,
} from "../fs01/fs01_codec.mjs";
import { decodeFs01Sparkless } from "../real_dsp/akina_real_dsp.mjs";
import {
  AKINA_RESOLVER_PRESETS,
  computeAkinaTractFrames,
} from "./akina_tract_model.mjs";
import {
  createAtomBankState,
  selectDirectAtoms,
} from "./direct_atoms.mjs";
import { buildDirectResidual } from "./direct_residual.mjs";

export const AKINA_RESOLVER_SR = FS01_SR;
export { AKINA_RESOLVER_PRESETS };

function resolveOpts(presetOrOpts) {
  if (typeof presetOrOpts === "string") {
    return AKINA_RESOLVER_PRESETS[presetOrOpts] ?? AKINA_RESOLVER_PRESETS.akina_resolver;
  }
  return { ...AKINA_RESOLVER_PRESETS.akina_resolver, ...(presetOrOpts || {}) };
}

/**
 * Strictly causal (ZERO t+2 future leak!) direct compiler:
 * KOE1 binary -> standard 52 B/hop FS01 binary (zero intermediate PCM, zero FFT).
 */
export function resolveKoeToAkinaFs01(koeBytes, presetOrOpts = "akina_resolver") {
  const t0 = performance.now();
  const opts = resolveOpts(presetOrOpts);
  const { tractRows, nFrames } = computeAkinaTractFrames(koeBytes, opts);
  const bankState = createAtomBankState(opts.seed);

  // Add 10 silent tail rows (100 ms) at the end for clean trailing release (strictly after input ends)
  const tailRows = 10;
  const totalRows = nFrames + tailRows;
  const rows = new Array(totalRows);

  let voicedRows = 0;
  let unvoicedRows = 0;
  let atomPowSum = 0;
  let resPowSum = 0;

  for (let i = 0; i < nFrames; i++) {
    const tr = tractRows[i];
    const { atoms, spillPower12 } = selectDirectAtoms(tr, bankState, opts);
    const resLevels = buildDirectResidual(tr, spillPower12, opts);
    rows[i] = { atoms, resLevels };

    if (tr.voiced) {
      voicedRows++;
      for (let k = 0; k < atoms.length; k++) atomPowSum += 0.5 * atoms[k].mag * atoms[k].mag;
      for (let b = 0; b < resLevels.length; b++) {
        const eff = resLevels[b] * opts.residualScale;
        resPowSum += eff * eff;
      }
    } else {
      let rp = 0;
      for (let b = 0; b < resLevels.length; b++) rp += resLevels[b] * resLevels[b];
      if (rp > 1e-10) unvoicedRows++;
    }
  }

  for (let i = nFrames; i < totalRows; i++) {
    rows[i] = { atoms: [], resLevels: new Float64Array(12) };
  }

  const sampleCount = totalRows * FS01_HOP;
  const fs01 = buildFs01Bytes(rows, sampleCount);
  const resolveMs = performance.now() - t0;

  return {
    fs01,
    rows,
    sr: FS01_SR,
    sampleCount,
    rowCount: totalRows,
    resolveMs,
    trace: {
      preset: opts.id,
      inputFrames: nFrames,
      voicedRows,
      unvoicedRows,
      voicedResPowerPct: (100 * resPowSum) / Math.max(1e-12, atomPowSum + resPowSum),
    },
  };
}

/**
 * Direct Japanese kana -> standard 52 B/hop FS01 binary (no intermediate WAV!).
 */
export function resolveAkinaFs01(kanaText, { preset = "akina_resolver", rate = 0.88 } = {}) {
  const opts = resolveOpts(preset);
  const srcKoe = synthSolo02(kanaText, { rate }).koe;
  const akinaKoe = bakeCompleteAkina(srcKoe, {
    f0Scale: opts.f0Scale,
    f0ShiftSt: opts.f0ShiftSt,
    sweetRelease: true,
    spotlessClosure: true,
  });
  const compiled = resolveKoeToAkinaFs01(akinaKoe, opts);
  return { ...compiled, koe: akinaKoe };
}

/**
 * Decode a standalone 52 B/hop FS01 binary using Sparkless Glottal-Locked decoding
 * (default) or standard fs01_codec.mjs decoding ({ sparkless: false }).
 * Strictly causal — no global post-normalization pass!
 */
export function renderAkinaResolverFs01(
  fs01Bytes,
  presetOrOpts = "akina_resolver",
  { sparkless = true, ...decodeOpts } = {},
) {
  const t0 = performance.now();
  const opts = resolveOpts(presetOrOpts);
  const samples = sparkless
    ? decodeFs01Sparkless(fs01Bytes, {
        residualScale: opts.residualScale,
        glottalDepth: opts.fs01GlottalDepth,
        seed: opts.seed,
        ...decodeOpts,
      })
    : decodeFs01(fs01Bytes, {
        residualScale: opts.residualScale,
        seed: opts.seed,
        ...decodeOpts,
      });
  const decodeMs = performance.now() - t0;
  return { samples, sr: FS01_SR, sampleRate: FS01_SR, decodeMs };
}

/**
 * End-to-end Japanese kana -> Direct FS01 Resolver -> 48 kHz Sparkless PCM.
 */
export function synthAkinaResolver(
  kanaText,
  { preset = "akina_resolver", rate = 0.88, sparkless = true, decodeOpts = {} } = {},
) {
  const opts = resolveOpts(preset);
  const resolved = resolveAkinaFs01(kanaText, { preset: opts, rate });
  const rendered = renderAkinaResolverFs01(resolved.fs01, opts, { sparkless, ...decodeOpts });
  return {
    ...rendered,
    fs01: resolved.fs01,
    koe: resolved.koe,
    trace: resolved.trace,
    resolveMs: resolved.resolveMs,
  };
}
