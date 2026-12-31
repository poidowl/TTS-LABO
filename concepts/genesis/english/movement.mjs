import { validateEnglishLaws } from "./laws.mjs";

// A 16 kHz recording resampled for fit.py provides no new upper-band
// evidence. Pass up to 6 kHz, then roll off to zero by 7 kHz.
const binHz = 93.75;
const taper = Array.from({ length: Math.ceil(7000 / binHz) }, (_, j) => {
  const x = Math.max(0, (j * binHz - 6000) / 1000);
  return (1 + Math.cos(Math.PI * x)) / 2;
});
const sum = (a, b) => a + b;
const mass = taper.reduce(sum, 0);

// Sample fit.py's seven knots (5%, 20%, ..., 95%) at the same frame
// centres as laws.mjs. Centre on the actual span, even for short phones.
function sample(knots, phase) {
  const u = Math.min(6, Math.max(0, (phase - 0.05) / 0.15));
  const k = Math.min(5, Math.floor(u));
  return taper.map((_, j) => knots[k][j] + (u - k) * (knots[k + 1][j] - knots[k][j]));
}

// Remove each bin's time average and each frame's common dB offset.
// Weight the latter by the same taper applied to the update. Both
// sums of the result are then zero, up to floating-point roundoff.
function relative(rows) {
  const mean = taper.map((_, j) => rows.reduce((s, row) => s + row[j], 0) / rows.length);
  return rows.map(row => {
    const delta = taper.map((w, j) => w * (row[j] - mean[j]));
    const common = delta.reduce(sum, 0) / mass;
    return delta.map((d, j) => d - common * taper[j]);
  });
}

/**
 * Mutate only the low-band log spectrum of articulated English frames.
 * The invariants are arithmetic dB means before further voice processing.
 * They do not establish linear power, perceived loudness or speaker identity.
 */
export function applyMovement(events, frames, laws) {
  validateEnglishLaws(laws); // Validate the entire en-1 profile before any edits.
  for (const { phone, stress, lo, hi } of events) {
    const key = phone + (stress ?? "");
    const n = hi - lo;
    if (phone === "SIL" || n < 2 || !Object.hasOwn(laws.phones, key)) continue;
    const profile = laws.phones[key];
    const span = Array.from(frames.slice(lo, hi));
    if (span.length !== n || span.some(frame => !frame?.row)) continue;

    const measured = relative(span.map((_, i) => sample(profile.rows, (i + 0.5) / n)));
    // Flat knots can also result from one usable observation in time.
    if (!measured.some(row => row.some(d => Math.abs(d) > 1e-6))) continue;
    const authored = relative(span.map(frame => frame.row));
    let peak = 0;
    const change = measured.map((row, i) => row.map((d, j) => {
      const difference = d - authored[i][j];
      peak = Math.max(peak, Math.abs(difference));
      return difference;
    }));
    if (peak < 1e-10) continue;
    // One scale per phone preserves centring. Limit the proposed change
    // to 6 dB, then shrink sparse targets as in useEnglishLaws.
    const weight = Math.min(1, 6 / peak) * profile.n / (profile.n + 6);
    for (const [i, frame] of span.entries())
      for (const [j, d] of change[i].entries()) frame.row[j] += weight * d;
  }
}
