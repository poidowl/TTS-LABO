// A whisper has a limited power budget. Protect rows whose spectral
// shape changes, even when the overall level is falling.
export function allocate(curve, start, end, { QUIET = 0, DICTION = 0 }) {
  const rows = curve.slice(start, end);
  const norm = rows.map(r => Math.hypot(...r));
  const total = norm.reduce((s, x) => s + x*x, 0);
  const budget = (1 - 0.55 * QUIET) ** 2;
  if (!total) return { budget, power: null, cue: null };
  // Unit-vector distance ignores pure changes of loudness. Suppress
  // unstable directions near silence and spread evidence over 3 rows.
  const floor = 0.1 * Math.sqrt(total / rows.length);
  const move = rows.map((r, t) => {
    const low = Math.min(norm[t], norm[t-1]);
    if (!t || !low) return 0;
    const d = Math.hypot(...r.map((x,j) =>
      x/norm[t] - rows[t-1][j]/norm[t-1]));
    return Math.min(1, d * 2) * low / (low + floor);
  });
  const cue = move.map((x,t) =>
    (move[t-1] || 0)*0.25 + x*0.5 + (move[t+1] || 0)*0.25);
  const weight = cue.map(c => 1 + 12 * DICTION * c*c);
  const want = cue.map(c => 1 + 0.65 * DICTION * c);
  const power = gains => gains.reduce((s,g,t) => s + (g*norm[t])**2, 0) / total;
  // Minimize sum(power[t]*weight[t]*(gain[t]-want[t])^2)
  // subject to the phrase budget. One multiplier couples all rows.
  const solve = lambda => weight.map((w,t) => want[t]*w/(w+lambda));
  let lo = 0, hi = 64;
  if (power(want) > budget) {
    for (let i = 0; i < 32; i++) {
      const mid = (lo+hi)/2;
      if (power(solve(mid)) > budget) lo = mid;
      else hi = mid;
    }
  } else hi = 0;
  const gains = solve(hi);
  let mass = 0, achieved = 0, target = 0;
  for (let t = 0; t < rows.length; t++) {
    const m = cue[t]**2 * norm[t]**2;
    mass += m;
    achieved += m * gains[t];
    target += m * want[t];
    curve[start+t] = rows[t].map(x => x*gains[t]);
  }
  return { budget, power: power(gains), cue: mass ?
    { target: target/mass, achieved: achieved/mass, shortfall: (target-achieved)/mass } : null };
}
