import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { makeAtlas } from "../concepts/akina/v12/atlas.mjs";
import { buildFs01Bytes, parseFs01Bytes, unpackFs01Level } from "../neon/fs01/fs01_codec.mjs";

const phrase = { file: "local.koe", start: 1, end: 4, marks: [["シ", "sh", "I", 2], ["タ", "t", "a", 3]] };
const tones = phaseRad => buildFs01Bytes([{}, {
  atoms: [{ freqHz: 800, mag: 0.1, phaseRad }],
}, { resLevels: [0.1] }, { atoms: [{ freqHz: 12000, mag: 0.1 }] }, {}]);

test("Labelled FS01 keeps only the requested interval and pooled powers", () => {
  const { meta, env } = makeAtlas([phrase], () => tones(0));
  assert.equal(env.length, 3 * 52);
  assert.deepEqual(env, makeAtlas([phrase], () => tones(2)).env);
  assert.deepEqual(meta.phones.シ, ["sh", "i"]);
  assert.equal(meta.edges[0][8], true);
  assert.equal(meta.edges[1][7], true);
  assert(!JSON.stringify(meta).includes("local.koe"));
  for (const [i, target] of [0.005, 0.01, 0.005].entries()) {
    const power = env.subarray(52 * i, 52 * (i + 1))
      .reduce((s, q) => s + unpackFs01Level(q) ** 2, 0);
    assert(Math.abs(power / target - 1) < 0.06); // 0.5 dB steps
  }
  assert(env.at(-1) > 0);
});

test("Invalid or ambiguous labels cannot silently produce an atlas", () => {
  const read = () => tones(0);
  for (const change of [
    { start: 2 }, { end: 6 }, { end: 3.5 }, { marks: [] },
    { marks: [["ッ", "", "cl", 2]] }, { marks: [["ン", "n", "a", 2]] },
    { marks: [["タ", "t", "o", 2]] }, { marks: [["シ", "sh", "i", 2], ["タ", "t", "a", 2]] },
  ]) assert.throws(() => makeAtlas([phrase, { ...phrase, ...change }], read));
  assert.throws(() => makeAtlas([phrase], () => buildFs01Bytes([{}, {}, {}, {}])), /silent/);
  assert.throws(() => makeAtlas([phrase], () => read().slice(1)), /FS01/);
});

test("Two public utterances cross at ノ in opposite directions, with standalone playback", t => {
  const dir = mkdtempSync(join(tmpdir(), "akina-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const dest = s => join(dir, s);
  const run = (...args) => execFileSync(process.execPath, args, {
    cwd: new URL("../concepts/akina/v12/", import.meta.url), stdio: "pipe",
  });
  run("teach.mjs", dest("samples"));
  const build = () => run("atlas.mjs", dest("samples/labels.json"), dest("atlas"));
  build();
  assert.throws(build, /EEXIST/);
  rmSync(dest("samples"), { recursive: true });
  run("compile.mjs", dest("atlas/voice"), "exchange.akina", dest("out.koe"), dest("trace.json"));
  const trace = JSON.parse(readFileSync(dest("trace.json")));
  const edges = JSON.parse(readFileSync(dest("atlas/voice.json"))).edges;
  assert.deepEqual(trace.map(t => edges[t.edge][11]), [0,0,0,0,1,1,1,1, 1,1,1,0,0,0]);
  assert.deepEqual(trace.filter(t => t.l === "ノ").map(t => t.r), ["ヒ", "ソ"]);
  rmSync(dest("atlas"), { recursive: true });
  run("playback/render.mjs", dest("out.koe"), dest("out.wav"));
  const pcm = readFileSync(dest("out.wav")).subarray(44);
  assert.equal(pcm.length, 2 * parseFs01Bytes(readFileSync(dest("out.koe"))).sampleCount);
  assert(pcm.some(Boolean));
});
