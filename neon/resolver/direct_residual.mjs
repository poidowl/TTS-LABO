/**
 * neon/resolver/direct_residual.mjs
 *
 * Direct 12-Band FS01 Residual Generator (bytes 40..51, 200 Hz .. 11.8 kHz).
 *
 * Combines three strictly physical, zero-collision broadband sources directly
 * in the FS01 12-band RMS domain:
 *   1. Unpicked harmonic & Lorentzian continuum spill (from direct_atoms.mjs),
 *      with <1.0 kHz low-band mud strictly suppressed.
 *   2. Unified Full-Band Vocal-Tract Breath ("息漏れ響き", 1.2 .. 11.5 kHz)
 *      driven by P_sub(t) * OQ(t) with causal -3 ms pre-aspiration lead and
 *      phase-locked to H1 by decodeFs01Sparkless -> 0 ms unity, ~20% glottal mod.
 *   3. Crisp Unvoiced Consonants (/s, sh, t, k, p, h, f/) and surgical Voiced
 *      Plosive Bursts (/d, z, g/ in レデ/トダ/シダ), strictly muted on pure vowels.
 */

import { AIR_HZ_GRID } from "../../concepts/koe/src/koe_codec.mjs";
import { FS01_RES_BANDS } from "../fs01/fs01_codec.mjs";
import {
  FS01_RES_CENTERS,
  FS01_RES_BW,
  interpLogGrid,
} from "./akina_tract_model.mjs";

function erbHz(f) {
  return 24.7 * (4.37 * (f / 1000.0) + 1.0);
}

// Precompute soft studio air-absorption rolloff per FS01 residual band
function airAbsorbGain(fc, cutoffHz) {
  const r = fc / Math.max(2000.0, cutoffHz);
  return 1.0 / Math.sqrt(1.0 + r * r * r * r);
}

/**
 * Compute the 12 FS01 residual band RMS levels directly for one 10 ms row.
 */
export function buildDirectResidual(tractRow, spillPower12, opts) {
  const resLevels = new Float64Array(FS01_RES_BANDS);
  const { voiced, voicedBurstW, tractBreathLin, airBinDb, isPreAsp, isReleaseTail } = tractRow;
  const invResScale = 1.0 / Math.max(0.2, opts.residualScale ?? 0.85);
  const absHz = opts.airAbsorbHz ?? 11200.0;

  // Low-band spill attenuation (bands 0..3 = 200..1043 Hz): keeps chest crystal-clean!
  const spillBandGain = [0.06, 0.12, 0.24, 0.45, 0.72, 0.88, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0];

  for (let b = 0; b < FS01_RES_BANDS; b++) {
    const fc = FS01_RES_CENTERS[b];
    let pow = 0.0;

    // 1) Unpicked harmonics & Lorentzian stochastic continuum spill
    if (voiced && spillPower12[b] > 0) {
      const g = spillBandGain[b];
      pow += spillPower12[b] * g * g;
    }

    // 2) Unified full-band vocal-tract breath ("息漏れ響き" + causal pre-aspiration / release tail)
    if ((voiced || isPreAsp || isReleaseTail) && tractBreathLin[b] > 0) {
      const tb = tractBreathLin[b];
      pow += tb * tb;
    }

    // 3) Unvoiced consonants (full band) & voiced plosive bursts (>= 1.8 kHz, bands 6..11 only!)
    const allowAir = !voiced || (voicedBurstW > 0 && b >= 6);
    if (allowAir && airBinDb) {
      const aDb = interpLogGrid(AIR_HZ_GRID, airBinDb, fc);
      if (aDb > -92.0) {
        const gate = voiced ? voicedBurstW : 1.0;
        const rawBwRatio = Math.sqrt(FS01_RES_BW[b] / Math.max(80.0, erbHz(fc)));
        const bwRatio = b >= 10 ? Math.min(1.25, rawBwRatio) * (b === 11 ? 0.80 : 0.92) : rawBwRatio;
        const aLin = Math.pow(10.0, aDb / 20.0) * opts.masterScale * opts.unvoicedAirScale * gate * bwRatio;
        pow += aLin * aLin;
      }
    }

    if (pow > 1e-14) {
      const absG = airAbsorbGain(fc, absHz);
      // Compensate decodeFs01Sparkless residualScale so emitted FS01 rows encode true physical RMS
      resLevels[b] = Math.sqrt(pow) * absG * invResScale;
    }
  }

  return resLevels;
}
