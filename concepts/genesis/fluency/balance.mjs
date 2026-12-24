// Experiment on the clock of the spectral envelope. Nothing here sees
// rendered PCM, recognizes speech, estimates a fundamental or sets a gain.
// A coordinate is a square root of a fraction of spectral power.
function shape({ row }) {
  const dbs = row.slice(0, 129);
  const peak = Math.max(...dbs);
  const x = dbs.map(db => 10 ** ((db - peak) / 20));
  const norm = Math.hypot(...x);
  return x.map(v => v / norm);
}
const diff = (x, y) => x.map((v, k) => v - y[k]);
const length = x => Math.hypot(...x);
function dot(a, b) {
  let sum = 0;
  for (let k = 0; k < a.length; k++) sum += a[k] * b[k];
  return sum;
}

// As in motion.py, take the participation ratio of the uncentered
// velocity Gram matrix. Stillness has no measured direction.
export function dimension(velocities) {
  let trace = 0, square = 0;
  for (let i = 0; i < velocities.length; i++) {
    for (let j = 0; j <= i; j++) {
      const value = dot(velocities[i], velocities[j]);
      if (i === j) trace += value;
      square += (i === j ? 1 : 2) * value * value;
    }
  }
  return trace > 1e-16 ? trace * trace / square : null;
}

function inspect(x, left, right) {
  const steps = x.slice(1).map((v, i) => diff(v, x[i]));
  const speed = Math.max(...steps.map(length));
  const turns = steps.slice(1).map((v, i) => length(diff(v, steps[i])));
  const bend = Math.max(...turns);
  // Include both fixed endpoints. Their second differences still
  // depend on the neighboring movable rows.
  const entry = length(diff(steps[0], diff(x[0], left)));
  const exit = length(diff(diff(right, x.at(-1)), steps.at(-1)));
  const peak = Math.max(entry, bend, exit);
  const effort = Math.hypot(entry, ...turns, exit);
  const width = Math.min(4, steps.length - 1);
  const first = dimension(steps.slice(0, width)), last = dimension(steps.slice(-width));
  const swing = first === null || last === null ? null : Math.abs(last - first);
  return { speed, bend, entry, exit, peak, effort, first, last, swing };
}

// Keep the same ordered trajectory. Change where we are on that
// trajectory at a given instant by at most two 10 ms hops.
function clock(path, smooth) {
  const last = path.length - 1;
  const distance = [0];
  for (let i = 1; i <= last; i++)
    distance.push(distance[i-1] + length(diff(path[i], path[i-1])));
  const time = [0];
  for (let i = 1; i < last; i++) {
    const f = i / last;
    const target = distance[last] * (smooth ? f*f*(3 - 2*f) : f);
    let j = 1;
    while (j < last && distance[j] < target) j++;
    if (distance[j] === distance[j-1]) return path.map((_, k) => k);
    const t = j - 1 + (target - distance[j-1]) / (distance[j] - distance[j-1]);
    time.push(Math.min(i+2, Math.max(i-2, t)));
  }
  return [...time, last];
}

function sample(frames, i, t) {
  if (t === i) return frames[i];
  const j = Math.floor(t), u = t-j;
  const a = frames[j].row, b = frames[u ? j+1 : j].row;
  const row = frames[i].row.slice();
  // Keep the source and its aperiodic share on the original clock.
  for (let k = 0; k < 140; k++)
    if (k < 129 || k >= 134) row[k] = a[k] + u * (b[k] - a[k]);
  return { hz:frames[i].hz, row };
}

// Voicing contrasts can depend on the vowel before/after a release.
// Restrict each movable margin to a vowel or sonorant neighbor.
// Japanese /N/ and English /N/ are both nasal. Keep the brief Japanese
// tap /r/ intact as well as its flanks (English /R/ is an approximant).
const sonorants = new Set("m n N my ny y w M NG L R W Y".split(" "));

// Consider only vowel margins adjacent to another phone. Never move the
// center frame(s), endpoints, consonants, explicit gaps or phrase edges.
export function balance(frames, events, { guard = true } = {}) {
  const out = frames.slice(), joins = [];
  for (const [idx, e] of events.entries()) {
    if (!e.vowel || e.silent) continue;
    // The middle two (odd length: three) and the outer endpoints
    // are fixed, so adjacent tests can never move each other's context.
    const span = Math.min(5, Math.floor((e.hi - e.lo) / 2) - 1);
    if (span < 3) continue;
    for (const side of [-1, 1]) {
      const other = events[idx+side];
      if (!other || other.silent || !(other.vowel || sonorants.has(other.phone))) continue;
      const at = side < 0 ? e.lo : e.hi;
      if ((side < 0 ? other.hi : other.lo) !== at) continue;
      const lo = side < 0 ? e.lo : e.hi - span - 1;
      const group = frames.slice(lo, lo+span+1);
      const left = shape(frames[lo-1]), right = shape(frames[lo+span+1]);
      const path = group.map(shape), before = inspect(path, left, right);
      if (before.swing === null || before.bend < 1e-8) continue;
      let best = before, timing = null, blocked = 0;
      const trials = [];
      for (const smooth of [false, true]) {
        const alt = clock(path, smooth);
        for (const amount of [1, 0.5]) {
          const time = alt.map((t,i) => i + amount * (t-i));
          const rows = time.map((t,i) => sample(group,i,t));
          const check = inspect(rows.map(shape), left, right);
          const reasons = [];
          if (check.peak > before.peak + 1e-10) reasons.push("peak");
          if (check.effort >= before.effort - 1e-10) reasons.push("effort");
          if (check.speed > before.speed + 1e-10) reasons.push("speed");
          if (check.bend >= before.bend - 1e-10) reasons.push("bend");
          const veto = check.swing === null || check.swing > before.swing + 1e-10;
          if (!reasons.length && veto) blocked++;
          if (guard && veto) reasons.push("dimension");
          trials.push({ smooth, amount, time, check, reasons });
          if (reasons.length) continue;
          if (check.effort < best.effort) {
            best = check;
            timing = time;
          }
        }
      }
      if (timing)
        for (let i = 1; i < span; i++) out[lo+i] = sample(group, i, timing[i]);
      joins.push({ at, phone:e.phone, side, lo, before, after:best, timing, blocked, trials });
    }
  }
  return { frames:out, joins };
}
