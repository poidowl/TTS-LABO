import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { perform, scenes } from "./perform.mjs";
import { encodeWav } from "../../../src/wav.mjs";

const axes = ["expected", "value", "doubt", "load"];
const options = { help: { type: "boolean" }, fluent: { type: "boolean" } };
for (const key of ["lang", "scene", "intensity", ...axes, "wav", "fs01", "trace"])
  options[key] = { type: "string" };

try {
  const { values: v, positionals } = parseArgs({ options, allowPositionals: true });
  if (v.help) {
    console.log('node cli.mjs "おかえり" --lang ja|en --scene ' + Object.keys(scenes).join("|") +
      '\n--fluent   retime vowel transitions with an effective-dimension guard\n--intensity 0..1 --expected 0..1 --value=-1..1 --doubt 0..1 --load 0..1' +
      '\n--wav out.wav --fs01 out.fs01 --trace score.json\nWithout output files, print score JSON.');
  } else {
    if (positionals.length !== 1) throw Error("Pass one line of dialogue. See --help");
    const number = key => {
      if (!v[key].trim()) throw Error("Missing " + key);
      return Number(v[key]);
    };
    const state = Object.fromEntries(axes.filter(k => k in v).map(k => [k, number(k)]));
    const { audio, fs01, trace } = perform(positionals[0], {
      lang: v.lang, scene: v.scene, fluent: v.fluent, intensity: "intensity" in v ? number("intensity") : 1, state,
    });
    const paths = ["wav","fs01","trace"].filter(k => k in v);
    if (new Set(paths.map(k => resolve(v[k]))).size !== paths.length)
      throw Error("Use a different file for each output");
    const data = { fs01, wav: encodeWav(audio, trace.sampleRate), trace: JSON.stringify(trace,null,2) + "\n" };
    if (!paths.length) process.stdout.write(data.trace);
    for (const key of paths) writeFileSync(v[key], data[key], { flag: "wx" });
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
