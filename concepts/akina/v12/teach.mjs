// Reproducible sources for the public example. The two *new* readings
// are intentionally absent here and are compiled in a separate process.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { makeHitofude, PRESETS, SR } from "../../../src/engines/hitofude.mjs";
import { resampleTo } from "../../../src/wav.mjs";
import { encodeFs01, FS01_HOP, FS01_SR } from "../../../neon/fs01/fs01_codec.mjs";

const [dir, ...rest] = process.argv.slice(2);
if (!dir || rest.length) throw Error("node teach.mjs new-directory");
mkdirSync(dir, { mode: 0o700 });
const save = (name, data) => writeFileSync(resolve(dir, name), data, { mode: 0o600, flag: "wx" });
const labels = ["アシタノソラ", "ホシノヒカリ"].map((text, i) => {
  const { samples, moras } = makeHitofude(text, { ...PRESETS.sasayaki, pre: 0.06 });
  const pcm = resampleTo(samples, SR, FS01_SR);
  const file = i + ".koe";
  save(file, encodeFs01(pcm));
  // Hitofude gives vowel onset b and end e in seconds.
  const marks = moras.map(({ t, c, v, b, e }) =>
    [t, c, v, Math.round((b + e) * 0.5 * FS01_SR / FS01_HOP)]);
  return { file, start: 0, end: Math.ceil(pcm.length / FS01_HOP), marks };
});
save("labels.json", JSON.stringify(labels, null, 2));
