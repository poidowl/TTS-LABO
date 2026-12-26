// Station FS01 only. Use the operator group's dB response, never its
// vacuum voicing / pitch defaults. FrameOp.tilt(-1/4) = +0.753 dB/octave.
// An artistic ceiling, not a speaker estimate or an intelligibility score.
import { FrameOp, evaluateEnv129 } from "../operators/algebra.mjs";
import { envelope129 } from "../operators/vessel-envelope.mjs";
import { drives, step } from "../../akina/neon/mind.mjs";
import { timebase } from "../../akina/neon/direction.mjs";

const bright = evaluateEnv129(FrameOp.tilt(-0.25).apply());
const vowels = new Set(["a", "i", "u", "e", "o"]);
const hopMs = 10;

// The fitted response has its own budget, independent of the acting tilt.
// Enforce it on the actual FS01 grid, including DC, before touching a frame.
function boundedResponse(coeffs) {
  if (!Array.isArray(coeffs)) throw Error("Invalid vessel coefficients");
  const db = envelope129(coeffs);
  if (db.some(x => Math.abs(x) > 3 + 1e-9)) throw RangeError("Vessel response exceeds 3 dB");
  return db;
}

export function vesselDb(profile) {
  if (!profile || typeof profile !== "object" || Array.isArray(profile) ||
      Object.keys(profile).length !== 2 || !Object.hasOwn(profile, "schema"))
    throw Error("Invalid vessel profile");
  if (profile.schema === "genesis.vessel.v1" && Object.hasOwn(profile, "coeffs"))
    return boundedResponse(profile.coeffs);
  if (profile.schema !== "genesis.vessel.v2" || !Object.hasOwn(profile, "byVowel"))
    throw Error("Invalid vessel profile");
  const table = profile.byVowel;
  if (!table || typeof table !== "object" || Array.isArray(table) ||
      Object.keys(table).length !== vowels.size || !Object.keys(table).every(v => vowels.has(v)))
    throw Error("Invalid vessel vowel table");
  return Object.fromEntries([...vowels].map(v => [v, boundedResponse(table[v])]));
}

// Read the pinned AKINA clock without committing a turn. For a sounding
// span, project the same load update as mind.elapse, while step(wait)
// supplies arousal and valence decay. Station state is always ready.
export function advanceDelivery(at, ms, clock, sounding) {
  const next = step(at, { type: "wait", ms }, clock).state;
  if (!sounding) return next;
  return { ...next, load: at.load + (1 - at.load) * (1 - 2 ** (-ms / clock.effort)) };
}

// Follow the already directed clock. Neither commit this preview as a
// delivered turn nor carry it to another request on a warm station worker.
export function expressVowels(score, state, unit, vessel) {
  const clock = timebase(unit);
  let at = state;
  for (const e of score.events) {
    const speech = e.group >= 0;
    const ms = (e.hi - e.lo) * hopMs;
    if (speech && vowels.has(e.symbol) && e.hi - e.lo >= 5) {
      const middle = advanceDelivery(at, ms / 2, clock, true);
      const { push, bow } = drives(middle);
      // The ordinary MC sends no acting instruction. Recovery and the
      // existing accent already vary within a line. Focus gets full accent.
      const accent = e.emphasis || e.note?.hi ? 1 : 0.65;
      const intent = 0.25 * (push + bow - middle.doubt);
      const amount = Math.max(0, Math.min(1, (1 - middle.load) * accent + intent));
      // Uppercase I/U can fall back to a lowercase symbol when the voice
      // lacks a devoiced target. Keep the reading's voicing decision.
      const response = vessel instanceof Float64Array ? vessel : vessel?.[e.symbol];
      const residual = response && vowels.has(e.note?.v);
      if (amount > 0 || residual) {
        for (let i = e.lo + 2; i < e.hi - 2; i++) {
          const f = score.frames[i];
          if (!f || f.row.slice(129, 134).every((x) => x >= 0.9999)) continue;
          // Two 10 ms guards on each edge, then half and full strength.
          // The connected renderer overlaps frames across these boundaries.
          const edge = Math.min(i - e.lo, e.hi - 1 - i);
          const weight = edge === 2 ? amount / 2 : amount;
          const row = f.row.slice();
          for (let k = 0; k < bright.length; k++) row[k] += weight * bright[k];
          if (residual) {
            const scale = edge === 2 ? 0.5 : 1;
            for (let k = 0; k < bright.length; k++) row[k] += scale * response[k];
          }
          score.frames[i] = { ...f, row };
        }
      }
    }
    at = advanceDelivery(at, ms, clock, speech);
  }
}
