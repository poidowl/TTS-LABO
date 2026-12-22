// Apply to the chosen phrase only. A row and its amplitude are shared,
// never edited. Changing the requested frequency also changes the decoder's
// sampling of the spectral envelope. Nothing here is a measured pitch label.
export function transplant(score, group, coefficients, recenter) {
  const { events, frames } = score;
  if (
    !Array.isArray(coefficients) ||
    coefficients.length < 1 ||
    coefficients.length > 3 ||
    !coefficients.every(Number.isFinite)
  )
    throw Error("Expected one to three finite coefficients");
  if (!Number.isSafeInteger(group) || group < 0) throw Error("Select a phrase");
  const phones = events.filter((e) => e.group === group);
  if (!phones.length) throw Error("Missing target phrase");
  const start = phones[0].lo,
    end = phones.at(-1).hi;
  const view = frames.slice();
  const values = [],
    before = [];
  for (const [i, e] of phones.entries()) {
    if (
      !Number.isSafeInteger(e.lo) ||
      !Number.isSafeInteger(e.hi) ||
      e.hi <= e.lo ||
      e.lo < 0 ||
      e.hi > frames.length
    )
      throw Error("Expected a nonempty interval inside the score");
    for (let j = e.lo; j < e.hi; j++) {
      if (!frames[j] || !Number.isFinite(frames[j].hz) || !(frames[j].hz > 0) || j !== start + values.length)
        throw Error("Expected contiguous score rows");
      const x = (2 * (i + (j + 0.5 - e.lo) / (e.hi - e.lo))) / phones.length - 1;
      values.push(coefficients.reduceRight((z, c) => z * x + c, 0));
      before.push(12 * Math.log2(frames[j].hz / 220));
    }
  }
  const mean = (t) => t.reduce((a, v) => a + v, 0) / t.length;
  const delta = recenter ? mean(before) - mean(values) : 0;
  values.forEach((v, i) => {
    const hz = 220 * 2 ** ((v + delta) / 12);
    if (!(hz >= 70 && hz <= 850)) throw Error("音高が合成範囲外です");
    view[start + i] = { ...frames[start + i], hz };
  });
  return { frames: view, start, end, delta, before, after: values.map((v) => v + delta) };
}
