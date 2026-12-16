// Only the score writer and reference tests need a separate Neon checkout.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { compileScore } from "./resolve.mjs";
import { pauses, addRests } from "./speech.mjs";
export async function upstream(dir) {
  const load = (name) => import(pathToFileURL(resolve(dir, name)));
  const { synthSolo02 } = await load("src/engines/solo02.mjs");
  const { bake } = await load("concepts/astra/summit-bake/bake.mjs");
  const { bakeCompleteAkina, COMPLETE_AKINA_PRESETS, renderCompleteAkina } = await load(
    "neon/solo02_kawaii/complete_akina.mjs",
  );
  const { CRYSTAL_PRESETS, renderKoe1Crystal48k } = await load(
    "neon/solo02_kawaii/crystal_koe1_renderer.mjs",
  );
  const options = { f0Scale: 1.18, f0ShiftSt: -0.35 };
  function source(text, style, rate = 1) {
    const raw = synthSolo02(text, { rate }).koe;
    if (style === "bright") return bake(raw, CRYSTAL_PRESETS.magical_mirai);
    if (style === "velvet") return bakeCompleteAkina(raw, options);
    throw Error("Unknown score style");
  }
  return {
    source,
    resolve(text, style, rate = 1, phrasing = "grid") {
      if (!["grid", "speech"].includes(phrasing)) throw Error("Unknown phrasing");
      const input = source(text, style, rate);
      const y = compileScore(input, style, COMPLETE_AKINA_PRESETS.v11_natural);
      return phrasing === "speech" && style === "velvet" ? addRests(y, pauses(input)) : y;
    },
    reference(text, style, rate = 1) {
      if (style === "bright")
        return renderKoe1Crystal48k(synthSolo02(text, { rate }).koe, "magical_mirai").samples;
      if (style === "velvet")
        return renderCompleteAkina(source(text, style, rate), "v11_natural").samples;
      throw Error("Unknown score style");
    },
  };
}
