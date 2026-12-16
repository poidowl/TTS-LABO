// Synthetic counterexamples for the optional --contact pass. All shapes are
// constructed here. No audio or measurements are needed to synthesize them.
import { packFs01Level as pack } from "../../../neon/fs01/fs01_codec.mjs";
import { indexAtlas } from "./engine/path.mjs";

export function boundaryExample(entrance = 4) {
  const phones = {
    ア: ["", "a"], イ: ["", "i"], テ: ["t", "e"], ニ: ["n", "i"],
    シ: ["sh", "i"], チ: ["ch", "i"], ミ: ["m", "i"], ッ: ["", "cl"],
  };
  const centres = Array.from({ length: 52 }, (_, j) =>
    950 * Math.expm1(j * Math.log1p(12000 / 950) / 51));
  const edges = [], codes = [];
  const phrases = ["チニ", "ミ", "シッテ", "イッテ", "アミ"];
  for (const [file, text] of phrases.entries()) {
    const q = ["#", "#", ...text, "#", "#"];
    for (let i = 0; i <= text.length; i++) {
      const [prev, l, r, next] = q.slice(i, i + 4);
      const n = r === "ッ" ? 6 : 10;
      // The clean approach is only available for a second choice.
      const probe = text === "イッテ" ? 4 : 0;
      edges.push([prev, l, r, next, codes.length / 52, n, probe, false, false, i, text.length, file]);
      for (let t = 0; t < n; t++) {
        for (const f of centres) {
          const peak = (centre, width) => Math.exp(-(((f - centre) / width) ** 2));
          const vowel = 0.014 * peak(3100, 700) + 0.004 * peak(700, 250);
          const ridge = 0.05 * peak(580, 160);
          const hiss = 0.012 * peak(7600, 1400);
          const u = (t + 0.5) / n;
          let v = vowel;
          if (r === "チ") v = hiss;
          if (l === "チ") v = (1 - u) * hiss + u * vowel + (t === 1 ? ridge : 0);
          if (r === "ッ") v = (l === "シ" ? entrance * hiss : vowel) * (1 - u);
          if (l === "ッ") v *= u;
          if (r === "#") v *= 1 - u;
          if (l === "#") v *= u;
          codes.push(pack(v));
        }
      }
    }
  }
  return indexAtlas({ format: "whisper/0.5", phones, centres, edges }, Buffer.from(codes));
}
