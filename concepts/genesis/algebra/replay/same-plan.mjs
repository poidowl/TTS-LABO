// Offline replay only. Never edit the station decoder or its require cache.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import { loadVoice } from "../../../akina/neon/voice.mjs";
import { DEFAULT_SEED } from "../../../akina/neon/score.mjs";
import { decodeDm02 } from "../../../akina/neon/codec.mjs";
import { compileLine } from "../../kokoro/station-score.mjs";
import { synth } from "../../kokoro/voice.mjs";
import stock from "../../on_air/render.cjs";

function withoutH1() {
  const src = readFileSync(new URL("../../on_air/sparkless.cjs", import.meta.url), "utf8");
  const call = "const h1Atom = detectFundamentalH1(row.atoms, prevH1Hz);";
  assert.equal(src.split(call).length, 2, "Review changed H1 call site");
  const edited = src.replace(call, "const h1Atom = null;");
  assert.equal(edited.match(/\bdetectFundamentalH1\s*\(/g)?.length, 1, "Expected only the declaration");
  const mod = {};
  runInNewContext(edited, { module: mod, Uint8Array, Float32Array });
  return mod.exports;
}

export function compare(request, voice) {
  const { score, dm02 } = compileLine(request, voice, "dm02");
  // The listening session predates the announcer correction.
  const dm = decodeDm02(dm02, { seed: DEFAULT_SEED, announcer: false });
  const desk = synth(score, "fs");
  const bytes = Buffer.from(desk.bytes);
  const bypass = withoutH1();
  const free = bypass(bytes, { glottalDepth: 0, plosiveGuard: false, residualScale: 1, seed: 108 });
  assert.deepEqual(free, desk.samples, "Check the desk H1 dependency");
  const tracks = { DM02: dm, "FS01-desk-noH1": free, "FS01-stock": stock(bytes) };
  for (const x of Object.values(tracks)) {
    assert.equal(x.length, score.frames.length * 480);
    assert(x.every(Number.isFinite));
  }
  const bypassResult = bypass(bytes);
  return { tracks, stockUsesH1: !tracks["FS01-stock"].every((x, i) => x === bypassResult[i]) };
}

// Mono IEEE float. Preserve the original gain, including samples above unity.
export function wave(x) {
  const b = Buffer.alloc(56 + x.length * 4);
  b.write("RIFF"); b.writeUInt32LE(b.length - 8, 4); b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(3, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(48000, 24); b.writeUInt32LE(192000, 28);
  b.writeUInt16LE(4, 32); b.writeUInt16LE(32, 34);
  b.write("fact", 36); b.writeUInt32LE(4, 40); b.writeUInt32LE(x.length, 44);
  b.write("data", 48); b.writeUInt32LE(x.length * 4, 52);
  x.forEach((v, i) => b.writeFloatLE(v, 56 + 4 * i));
  return b;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const args = process.argv.slice(2);
  let voice, request;
  if (args.length === 2 && args[0] === "--demo") {
    const { rules, unit } = await import("../../../../test/kokoro-fixture.mjs");
    voice = { model: rules, unit };
    request = { text: "あき、きた。", moras: ["ア", "キ", "キ", "タ"] };
  } else if (args.length === 4) {
    voice = loadVoice(args[0], args[1]);
    request = JSON.parse(readFileSync(args[2], "utf8"));
  } else throw Error("Expected --demo OUT or RULES UNITS REQUEST OUT");
  const { tracks, stockUsesH1 } = compare(request, voice);
  const out = args.at(-1);
  mkdirSync(out, { mode: 0o700 });
  for (const [name, x] of Object.entries(tracks))
    writeFileSync(join(out, name + ".wav"), wave(x), { flag: "wx", mode: 0o600 });
  console.log("Desk equals no-H1. Stock changed with H1 bypass:", stockUsesH1);
}
