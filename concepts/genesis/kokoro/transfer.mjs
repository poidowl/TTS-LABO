// Research audition. Same kana, time, articulation and motivation.
// Apply movements measured relative to the pooled reference to the last
// phrase only, at score level. Never use these corrections for prediction.
import { contour } from "./voice.mjs";
import { nearest } from "./reach.mjs";

export const transferLabels = [
  "🍎 台詞どおり",
  "🦍 自動の式が届く所",
  "🎺 録音の大きな動き",
  "🐼 録音の細かい動きも",
];
export function curve(q, t) {
  return [contour(t, q.height, q.slope, q.bow), q.level];
}
export function movement(source, units) {
  const { knots, wide } = source;
  if (knots.length !== 13 || knots.some((x) => x.length !== 2 || !x.every(Number.isFinite)))
    throw Error("13点の指示を確認してください");
  const map = (fn) => Object.fromEntries(["height", "level", "slope", "bow"].map((k) => [k, fn(k)]));
  const normal = map((k) => wide[k] / units[k]);
  const projected = nearest(normal);
  const near = projected.squared === 0 ? { ...wide } : map((k) => projected.fit[k] * units[k]);
  const fine = knots.map(([h, g], i) => {
    const [a, b] = curve(wide, i / 12);
    return [h - a, g - b];
  });
  function effect(stage, t) {
    if (stage === 0) return [0, 0];
    if (stage === 1) return curve(near, t);
    const main = curve(wide, t);
    if (stage === 2) return main;
    const x = t * 12,
      i = Math.min(11, Math.floor(x));
    return main.map((y, k) => y + fine[i][k] + (fine[i + 1][k] - fine[i][k]) * (x - i));
  }
  return { normal, projected, near, fine, effect };
}

// The broad audition also works without the measurement bundle or
// research functions, as an ordinary script for the UP voice path.
export function script(text, group, wide) {
  return [
    { type: "begin", text, want: 0 },
    { type: "intonation", group, movement: { ...wide } },
    { type: "try" },
  ];
}
export function transplant(plan, source, units) {
  const { effect, ...movementData } = movement(source, units);
  const group = plan.events.findLast((e) => e.group >= 0)?.group;
  const cells = plan.events.filter((e) => e.group === group);
  if (!cells.length) throw Error("最後の節がありません");
  const lo = cells[0].lo,
    hi = cells.at(-1).hi;
  return transferLabels.map((name, stage) => {
    const frames = plan.frames.map((f, i) => {
      if (i < lo || i >= hi || !stage) return f;
      const [shift, db] = effect(stage, (i + 0.5 - lo) / (hi - lo));
      const hz = f.hz * 2 ** (shift / 12);
      if (!Number.isFinite(hz) || hz < 70 || hz > 850 || !Number.isFinite(db))
        throw Error("移した高さが合成の範囲外です");
      const row = f.row.slice();
      row[140] += db;
      return { hz, row, shift: f.shift + shift, db: f.db + db };
    });
    const transfer = {
      name,
      source,
      group,
      lo,
      hi,
      stage,
      ...movementData,
      applied: Array.from({ length: 13 }, (_, i) => effect(stage, i / 12)),
    };
    return { ...plan, frames, info: { ...plan.info, transfer } };
  });
}
