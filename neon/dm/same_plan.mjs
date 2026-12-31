/**
 * neon/dm/same_plan.mjs — DM10 Blueprint `same-plan` Adapter (DM02 Articulatory Rows -> DM10 12 B)
 *
 * Translates speaker-locked DM02 8 B articulatory rows (`{ f0, driveDb, f1, f2, f3, nasal, constr, place }`)
 * 1-to-1 into speaker-neutral DM10 12 B binary bytes so the EXACT SAME articulatory score can be
 * rendered cleanly via `Phi_canon -> VesselOp -> FS01/132 -> unmodified Sparkless v2` with ZERO
 * old 7-branch IIR waveform code inside `neon/dm/`.
 */

import {
  DM12_F1_MAX,
  DM12_F1_MIN,
  DM12_F2_MAX,
  DM12_F2_MIN,
  DM12_F3_MAX,
  DM12_F3_MIN,
  encodeDm12,
} from "./format12.mjs";
import { resolveVessel } from "./vessel.mjs";

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

/**
 * Map decoded DM02 rows (or `{ rows }` from `parseDm02Bytes`) into a speaker-neutral 12 B DM10 packet.
 * Strips the source speaker's tract scale `lambda` and pitch center `pitchMeanSt` so re-applying the
 * target `VesselOp` recovers the exact same speaker pitch & formants (or swaps cleanly to any speaker!).
 */
export function dm02RowsToDm12(dm02RowsOrParsed, opts = {}) {
  const srcRows = Array.isArray(dm02RowsOrParsed) ? dm02RowsOrParsed : dm02RowsOrParsed?.rows;
  if (!Array.isArray(srcRows)) {
    throw new TypeError("dm02RowsToDm12 expects an array of DM02 rows or { rows }");
  }
  const refVessel = resolveVessel(opts.sourceVessel ?? "demon");
  const lam = opts.sourceLambda ?? refVessel.lambda;
  const baseSt = opts.sourcePitchMeanSt ?? (refVessel.pitchMeanSt + (refVessel.bowSt ?? 0) * 0.56);
  const pScale = opts.sourcePitchRangeScale ?? (refVessel.pitchRangeScale || 1);

  let pSubPrev = 0;
  let oqPrev = 0.95;
  let carryPitchSt = 0;
  const dmRows = srcRows.map((r) => {
    const voiced = r.f0 > 50;
    const active = r.driveDb > -74;
    const pGoal = active ? clamp(10 ** ((r.driveDb + 20) / 26), 0.01, 1) : 0;
    // Causal respiratory inertia (asymmetric onset/release prevents abrupt DM02 block cliffs)
    const pSub = pGoal > pSubPrev ? 0.5 * pGoal + 0.5 * pSubPrev : 0.35 * pGoal + 0.65 * pSubPrev;
    const oqGoal = active
      ? (voiced ? clamp(0.42 + 0.32 * clamp((-28 - r.driveDb) / 28, 0, 1), 0.36, 0.82) : 0.92)
      : 0.95;
    const oq = pSub < 0.03 ? 0.95 : clamp(0.5 * oqGoal + 0.5 * oqPrev + 0.25 * (1 - pSub) ** 3, 0.25, 0.95);
    pSubPrev = pSub;
    oqPrev = oq;

    if (pSub < 0.008) {
      return {
        dPitchSt: null,
        subglottal: 0,
        glottalOq: 0.95,
        f1: 500,
        f2: 1500,
        f3: 2500,
        lipRound: 0,
        velumNasal: 0,
        constrDeg: 0,
        constrPlace: 0.5,
        supraglottalP: 0,
      };
    }
    const constr = voiced ? clamp(r.constr * 0.85, 0, 0.85) : clamp(Math.max(0.45, r.constr), 0.45, 0.88);
    // Map DM02 place nibble (0=bilabial, 0.33=velar, 0.67=postalveolar, 0.93=alveolar) -> DM10 anatomical axis
    const place = r.place > 0.78 ? 0.46 : r.place > 0.55 ? 0.7 : r.place > 0.25 ? 0.85 : 0.12;
    const dPitchSt = voiced ? clamp((12 * Math.log2(r.f0 / 220) - baseSt) / pScale, -24, 24) : null;
    if (dPitchSt !== null) carryPitchSt = dPitchSt;
    return {
      dPitchSt: voiced ? dPitchSt : (active ? null : (oq < 0.90 ? carryPitchSt : null)),
      subglottal: pSub,
      glottalOq: oq,
      f1: clamp(r.f1 / lam, DM12_F1_MIN, DM12_F1_MAX),
      f2: clamp(r.f2 / lam, DM12_F2_MIN, DM12_F2_MAX),
      f3: clamp(r.f3 / lam, DM12_F3_MIN, DM12_F3_MAX),
      lipRound: r.f2 < 1450 ? 0.45 : 0.04,
      velumNasal: clamp(r.nasal ?? 0, 0, 1),
      constrDeg: active ? constr : 0,
      constrPlace: place,
      supraglottalP: voiced || !active ? 0 : clamp(pSub * 0.85, 0.12, 0.85),
    };
  });

  return encodeDm12(dmRows);
}
