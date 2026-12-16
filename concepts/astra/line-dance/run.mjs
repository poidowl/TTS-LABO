import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { play } from "./play.mjs";
import { wav } from "./wav.mjs";

const [command, ...args] = process.argv.slice(2);
const read = (path) => play(readFileSync(path)).samples;
function save(path, data) {
  writeFileSync(path, data, { flag: "wx" });
  console.log(path, data.length);
}
function balance(x) {
  let i = 0,
    j = x.length - 1;
  while (i <= j && Math.abs(x[i]) <= 1e-4) i++;
  while (j >= i && Math.abs(x[j]) <= 1e-4) j--;
  if (i > j) throw Error("Missing sound in comparison");
  const a = Float64Array.from(x.slice(Math.max(0, i - 4800), j + 7200));
  let sum = 0,
    sq = 0,
    peak = 0;
  for (const v of a) {
    sum += v;
    sq += v * v;
    peak = Math.max(peak, Math.abs(v));
  }
  const std = Math.sqrt(sq / a.length - (sum / a.length) ** 2);
  const g = Math.min(0.079 / std, 0.86 / peak);
  return a.map((x) => x * g);
}

if (command === "play" && args.length === 2) {
  save(args[1], wav(read(args[0])));
} else if (command === "duet" && args.length === 3) {
  const { mix } = await import("./stage.mjs");
  save(args[2], wav(mix(read(args[0]), read(args[1])), 2));
} else if (command === "write" && (args.length === 5 || args.length === 6)) {
  const { upstream } = await import("./upstream.mjs");
  const [root, style, kana, rate, dst] = args;
  if (!["bright", "velvet"].includes(style) || !kana || !(+rate > 0 && +rate <= 3))
    throw Error("Check style, kana and rate");
  const { resolve } = await upstream(root);
  save(dst, resolve(kana, style, +rate, args[5]));
} else if (command === "demo" && args.length === 2) {
  const [root, dir] = args;
  const { upstream } = await import("./upstream.mjs");
  const { resolve, reference } = await upstream(root);
  const { stage, relay, mix } = await import("./stage.mjs");
  const { buildPage } = await import("./page.mjs");
  mkdirSync(dir, { recursive: true });
  const file = (name) => join(dir, name);
  const write = (name, bytes) => {
    save(file(name), bytes);
    return readFileSync(file(name));
  };
  const { tracks, log } = stage(resolve);
  const parts = tracks.map((t, i) => write(["bright.koe", "velvet.koe"][i], t));
  const single = relay(resolve),
    bytes = write("relay.koe", single.bytes);
  const cues = { duet: log, relay: single.log };
  const { bend } = await import("./bend.mjs");
  const glide = write("glide.koe", bend(single));
  write("cues.json", JSON.stringify(cues, null, 2) + "\n");
  write("LineDance.wav", wav(mix(...parts.map((b) => play(b).samples)), 2));
  write("LineDance-SameNote.wav", wav(play(bytes).samples));
  write("LineDance-Glide.wav", wav(play(glide).samples));
  write("LineDance.html", buildPage([...parts, bytes, glide], cues));
  const script = "みぎ、ひだり。いっしょに、おどろう。";
  const pairs = [];
  for (const style of ["bright", "velvet"]) {
    const b = write(style + "-test.koe", resolve(script, style));
    pairs.push([balance(reference(script, style)), new Float64Array(22080), balance(play(b).samples)]);
  }
  const phrased = write("velvet-speech.koe", resolve(script, "velvet", 1, "speech"));

  const pad = new Float64Array(7200);
  const extra = [pad, ...pairs[1], new Float64Array(22080), balance(play(phrased).samples), pad];
  const takes = [pad, ...pairs[0], new Float64Array(40000), ...pairs[1], pad];
  write("Spacing.wav", wav(joinPCM(extra)));
  write("LineDance-AB.wav", wav(joinPCM(takes)));
  function joinPCM(takes) {
    const pcm = new Float64Array(takes.reduce((s, a) => s + a.length, 0));
    let i = 0;
    for (const a of takes) {
      pcm.set(a, i);
      i += a.length;
    }
    return pcm;
  }
} else {
  console.error(`node run.mjs demo /path/to/Neon output-folder
node run.mjs write /path/to/Neon bright|velvet 'かな' 1 new.koe [grid|speech]
node run.mjs play input.koe output.wav
node run.mjs duet bright.koe velvet.koe output.wav`);
  process.exitCode = 1;
}
