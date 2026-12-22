// Preserve existing study imports. Acting and phone planning live in AKINA.
import { encode132 } from "../algebra/desk-engine.mjs";
import { encode8, instrument } from "../../akina/neon/score.mjs";
import { contour, timebase, middle, direct, perform } from "../../akina/neon/direction.mjs";
import sparkless from "../on_air/sparkless.cjs";

export { contour, timebase, middle, direct, perform };

export function synth(score, route) {
  if (route === "fs") {
    const bytes = encode132(score.frames);
    const samples = sparkless(bytes, { glottalDepth: 0, plosiveGuard: false, residualScale: 1, seed: 108 });
    return { bytes, samples, audit: { seed: 108 } };
  }
  if (route === "dm") {
    const dm = encode8(score.frames),
      result = instrument(dm);
    return {
      bytes: dm.bytes,
      samples: result.full,
      akina: dm.score,
      audit: { ...dm.audit, ...result.audit },
    };
  }
  throw Error("再生経路を指定してください");
}
