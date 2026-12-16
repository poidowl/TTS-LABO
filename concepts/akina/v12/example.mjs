// A small artificial atlas for the public smoke test. No recordings or measurements.
// Direction changes and the short/long contrast are deliberately exaggerated.
import { packFs01Level as pack } from "../../../neon/fs01/fs01_codec.mjs";
import { indexAtlas } from "./engine/path.mjs";

export function example(dim = 52) {
  const centres = Array.from({ length: dim }, (_, j) =>
    950 * Math.expm1(j * Math.log1p(12000 / 950) / (dim - 1)));
  const phones = { ア: ["", "a"], イ: ["", "i"], テ: ["t", "e"], ッ: ["", "cl"] };
  const level = { "#": 0, ア: 1, イ: 0.75, テ: 0.8, ッ: 0.01 };
  function row(g, f) {
    const peak = g === "イ" ? 2900 : g === "テ" ? 1900 : 840;
    return 0.008 * level[g] * (0.2 + Math.exp(-(((f - peak) / 430) ** 2)));
  }
  const edges = [], codes = [];
  for (const [file, text] of ["アイアイ", "イッテイ"].entries()) {
    const s = ["#", "#", ...text, "#", "#"];
    for (let i = 0; i <= text.length; i++) {
      const [prev, l, r, next] = s.slice(i, i + 4);
      const n = r === "ッ" ? 6 : 10;
      edges.push([prev, l, r, next, codes.length / dim, n, 0, false, false, i, text.length, file]);
      for (let t = 0; t < n; t++)
        for (const f of centres) {
          const w = (t + 0.5) / n;
          codes.push(pack(row(l, f) * (1 - w) + w * row(r, f)));
        }
    }
  }
  const tie = { V: ["a"], C: ["イ"], on: [3], offset: codes.length, bytes: 2 * 23 * dim };
  for (const context of [0, 1])
    for (let t = 0; t < 23; t++)
      for (const f of centres) {
        const depth = context ? 0.9 : 0.35;
        const envelope = 1 - depth * Math.sin(Math.PI * t / 22) ** 2;
        codes.push(pack(row(t < 10 ? "ア" : "イ", f) * envelope));
      }
  return indexAtlas({ format: "whisper/0.5", centres, phones, edges, tie }, Buffer.from(codes));
}
