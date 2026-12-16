// Optional export for the motion comparison. Node 20+, little-endian host.
import { endianness } from "node:os";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { play } from "./play.mjs";
import { upstream } from "./upstream.mjs";

export const texts = [
  "みぎ、ひだり。いっしょに、おどろう。",
  "あしたの、ちゃいろいそら。",
  "あー、いー、うー、えー、おー。",
  "さしすせそ、ぱぴぷぺぽ。",
  "まだかな、もういいよ。",
  "ひそひそ、ないしょだよ。",
  "おやすみなさい。またあした、げんきにあおうね。",
  "いち、に、さん、し。",
  "あかいりんごを、ひとくち。",
  "ねえ、ほんとにそれでいいの？もうちょっとだけ、はなしきかせてよ。",
];
if (endianness() !== "LE") throw Error("This measurement writes little-endian Float32");
const [, , root, dir] = process.argv;
if (!root || !dir) throw Error("compare.mjs /path/to/Neon new-empty-folder");
const { resolve, reference, source } = await upstream(root);
mkdirSync(dir, { recursive: true });
for (const [i, line] of texts.entries())
  for (const [id, style] of [
    ["a", "bright"],
    ["b", "velvet"],
  ]) {
    const stem = join(dir, i + id);
    const scores = source(line, style);
    const compiled = resolve(line, style);
    writeFileSync(stem + ".koe", scores, { flag: "wx" });
    writeFileSync(stem + "-compiled.koe", compiled, { flag: "wx" });
    for (const [name, x] of [
      ["ref", reference(line, style)],
      ["direct", play(scores).samples],
      ["compiled", play(compiled).samples],
    ])
      writeFileSync(stem + name + ".f32", new Uint8Array(x.buffer, x.byteOffset, x.byteLength), {
        flag: "wx",
      });
  }
