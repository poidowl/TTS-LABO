// Offline player built from the same modules as the CLI. No PCM or resolver in the page.
import { readFileSync } from "node:fs";
import { mix } from "./stage.mjs";
import { wav } from "./wav.mjs";
const here = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const moduleUrl = (src) => "data:text/javascript;base64," + Buffer.from(src).toString("base64");
export function buildPage(scores, cues) {
  const codec = moduleUrl(here("../../koe/src/koe_codec.mjs"));
  const src = here("./play.mjs").replace("../../koe/src/koe_codec.mjs", codec);
  if (!src.includes(codec)) throw Error("Unable to inline decoder");
  const spec = {
    music: scores.map((b) => Buffer.from(b).toString("base64")),
    cues,
    decoder: moduleUrl(src),
    license: here("../../../LICENSE"),
  };
  return here("./player.template.html")
    .replace("/*__AUDIO__*/", () => mix.toString() + "\n" + wav.toString())
    .replace("/*__SCORES__*/", () => JSON.stringify(spec).replaceAll("<", "\\u003c"));
}
