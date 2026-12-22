import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodeDm02 } from "./codec.mjs";
import { compile, DEFAULT_SEED, extract, render, STEMS } from "./score.mjs";
import { splitSource, project } from "./layers.mjs";
import { readMono, wav } from "./audio.mjs";
import { partials, playPartials } from "./partials.mjs";

function sumError(reference, a, b) {
  let worst = 0;
  for (let j = 0; j < reference.length; j++)
    worst = Math.max(worst, Math.abs(reference[j] - a[j] - (b ? b[j] : 0)));
  return worst;
}

function target(dir) {
  mkdirSync(dir, { mode: 0o700 });
  const save = (file, bytes) => writeFileSync(join(dir, file), bytes,
    { flag: "wx", mode: 0o600 });
  // Protect speech-derived scores and reports even if run in a checkout.
  save(".gitignore", "*\n");
  const json = (name, data) => save(name + ".json", JSON.stringify(data) + "\n");
  const pcm16Clips = {};
  function audio(tracks) {
    for (const [name, samples] of Object.entries(tracks)) {
      const { bytes, clipped } = wav(samples);
      pcm16Clips[name] = clipped;
      save(name + ".wav", bytes);
    }
  }
  return { save, json, audio, pcm16Clips };
}

function neon(dir, bytes, seed, length) {
  const { rows, tracks, full, three, four, audit } = render(bytes, seed, length);
  dir.json("frames", rows);
  dir.audio({ full, three, four, ...tracks });
  return { three, four, audit };
}

function synthesize(dir, bytes, score, seed, n) {
  const { three, four, audit } = neon(dir, bytes, seed, n);
  const { full, tones, residual } = score;
  dir.audio({ partials: full, tones, residual });
  // The two instruments are synchronized by sample, not by F0. This
  // experiment retains the FS01 phase, guided only by S14 group powers.
  const { keep, other } = project(full, three, four);
  dir.audio({ guided: keep, guided_other: other });
  return { three, four, checks: { neon: audit,
    fs01SumMaxError: sumError(full, tones, residual),
    guidedSumMaxError: sumError(full, keep, other) } };
}

// Analyze once over the entire take. Slicing at analysis time changes
// phrase context and noise history. For listening, cut the results instead.
export function study(input, out, seed = DEFAULT_SEED) {
  const samples = readMono(readFileSync(input));
  const dir = target(out), pitch = [];
  const bytes = encodeDm02(samples, 48000, { onPitch: r => pitch.push(r) });
  const text = extract(bytes);
  const compiled = compile(text);
  if (!compiled.equals(bytes)) throw Error("AKINA did not preserve the DM02 score");
  dir.save("body.akina", text);
  dir.save("body.dm02", compiled);
  dir.json("pitch", pitch);
  dir.audio({ input: samples });
  const parts = partials(samples, seed);
  dir.save("partials.koe", parts.score);
  dir.json("take", { samples: samples.length, seed });
  const { three, four, checks } = synthesize(dir, compiled, parts, seed, samples.length);
  const layers = splitSource(samples);
  dir.audio(layers);
  const { keep, other } = project(samples, three, four);
  dir.audio({ hybrid: keep, hybrid_other: other });
  const report = { samples: samples.length, frames: pitch.length, seed,
    pitched: pitch.filter(r => r.encodedHz > 0).length,
    folded: pitch.filter(r => r.encodedHz > 0 && r.rawHz !== r.foldedHz).length,
    ...checks, directSumMaxError: sumError(samples, layers.rebuilt),
    hybridSumMaxError: sumError(samples, keep, other), pcm16Clips: dir.pcm16Clips };
  dir.json("report", report);
  return report;
}

// Only the two scores plus their common clock and seed. Deliberately do
// not load any original signal, direct STFT layer or pre-rendered audio.
export function replay(folder, out) {
  const read = file => readFileSync(join(folder, file));
  const { samples, seed } = JSON.parse(read("take.json"));
  if (!Number.isInteger(samples) || samples <= 0 || samples > 600 * 48000 ||
      !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw Error("Invalid take");
  const bytes = compile(read("body.akina").toString("utf8"));
  const partial = read("partials.koe");
  if (partial.length !== 16 + Math.ceil(samples / 480) * 52 ||
      partial.readUInt32LE(8) !== samples || Math.ceil(samples / 480) !== bytes.readUInt32LE(12))
    throw Error("Mismatched score clocks");
  const parts = playPartials(partial, seed);
  const dir = target(out);
  const { checks } = synthesize(dir, bytes, parts, seed, samples);
  dir.json("report", { ...checks, pcm16Clips: dir.pcm16Clips });
  return checks;
}

export function audition(bytes, selection = "full", seed = DEFAULT_SEED) {
  const { full, three, four, tracks } = render(bytes, seed);
  if (selection === "full") return full;
  if (selection === "three") return three;
  if (selection === "four") return four;
  const keys = selection.split(",");
  if (new Set(keys).size !== keys.length || !keys.every(k => STEMS.includes(k)))
    throw Error("Expected full, three, four, or distinct stem names");
  const mix = new Float64Array(full.length);
  for (const k of keys) {
    const stem = tracks[k];
    for (let i = 0; i < mix.length; i++) mix[i] += stem[i];
  }
  return mix;
}
