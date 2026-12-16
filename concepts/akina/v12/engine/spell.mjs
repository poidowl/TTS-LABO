// SPELL acts on the same vowel targets as SAY. Only the projection in
// the span of the five centred log spectra is changed. The inverse map
// and final energy normalization need not preserve that projection.
const dot = (x, y) => x.reduce((s, v, j) => s + v * y[j], 0);
function unit(x) {
  const n = Math.hypot(...x);
  if (!n) throw Error("母音の形を取得できません");
  return x.map((v) => v / n);
}
const encode = (x) => unit(x).map((v) => Math.log(v + 0.015));
const lerp = (x, y, t) => x.map((v, j) => v + t * (y[j] - v));
function axes(targets) {
  const means = Object.values(targets).map(encode);
  const centre = means[0].map(
    (_, i) => means.reduce((s, x) => s + x[i], 0) / means.length,
  );
  const basis = [];
  for (const row of means.slice(0, -1)) {
    let x = row.map((v, j) => v - centre[j]);
    for (const b of basis) {
      const q = dot(b, x);
      x = x.map((v, j) => v - q * b[j]);
    }
    if (Math.hypot(...x) > 1e-8) basis.push(unit(x));
  }
  return { centre, basis };
}
export function articulate(phrase, atlas, nuclei) {
  const { centre, basis } = axes(atlas.targets);
  const target = nuclei.map(({ v }) =>
    lerp(centre, encode(atlas.targets[v]), 1.35),
  );
  let p = 0;
  for (let i = 0; i < phrase.length; i++) {
    const t = i + 0.5;
    while (p + 1 < nuclei.length && nuclei[p + 1].anchor <= t) p++;
    const q = Math.min(p + 1, nuclei.length - 1);
    const span = nuclei[q].anchor - nuclei[p].anchor;
    const u = span ? (t - nuclei[p].anchor) / span : 0;
    // Hold for the first and last 24% of each transition.
    const f = Math.min(1, Math.max(0, (u - 0.24) / 0.52));
    const aim = lerp(target[p], target[q], f * f * (3 - 2 * f));
    const a = phrase[i],
      amp = Math.hypot(...a);
    if (amp < 1e-5) continue;
    const y = encode(a);
    const delta = aim.map((v, j) => 0.96 * (v - y[j]));
    for (const b of basis) {
      const step = dot(b, delta);
      for (let j = 0; j < y.length; j++) y[j] += step * b[j];
    }
    phrase[i] = unit(y.map((v) => Math.max(0, Math.exp(v) - 0.015))).map(
      (v) => v * amp,
    );
  }
}
