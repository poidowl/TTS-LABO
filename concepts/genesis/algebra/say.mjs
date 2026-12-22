// AKINA's local Genesis command. Only the private rule table and kana are
// loaded. No WAV input, training transcript, speech service or ONNX runtime.
import { readFileSync, writeFileSync, realpathSync, existsSync, mkdirSync, statSync } from "node:fs";
import { join, dirname, basename, resolve } from "node:path";
import { createHash } from "node:crypto";
import { wav } from "../../akina/neon/audio.mjs";
import { synthesize, instrument } from "./desk-engine.mjs";

function outputPath(dir) {
  const path = resolve(dir);
  let parent = realpathSync(dirname(path));
  const dest = join(parent, basename(path));
  for (;;) {
    const gd = join(parent, ".git");
    // An empty mount called .git is not a Git repository.
    const repo = existsSync(gd) && (statSync(gd).isFile() || existsSync(join(gd, "HEAD")));
    const bare = ["HEAD", "objects", "refs"].every((k) => existsSync(join(parent, k)));
    if (repo || bare) throw Error("Put private output outside the Git checkout");
    if (dirname(parent) === parent) break;
    parent = dirname(parent);
  }
  return dest;
}

export function run([path, reading, dir, ...extras]) {
  if (!path || !reading || !dir)
    throw Error(
      "node concepts/akina/akina.mjs genesis RULES KANA NEW_DIRECTORY [--options UAP] [--direction auto] [--speed 1] [--offset 0] [--gain 0] [--contrast 1] [--variants] [--link]",
    );
  const opts = {
    options: "UAP",
    direction: "auto",
    speed: 1,
    offset: 0,
    gain: 0,
    contrast: 1,
    variants: false,
    link: false,
  };
  while (extras.length) {
    const arg = extras.shift(),
      key = arg.slice(2);
    if (!arg.startsWith("--") || !Object.hasOwn(opts, key)) throw Error("Invalid option " + arg);
    if (typeof opts[key] === "boolean") opts[key] = true;
    else {
      if (!extras.length) throw Error("Missing value for " + arg);
      const value = extras.shift();
      opts[key] = typeof opts[key] === "number" ? Number(value) : value;
    }
  }
  const root = outputPath(dir);
  const data = readFileSync(path);
  const model = JSON.parse(data);
  const model_sha256 = createHash("sha256").update(data).digest("hex");
  const { events, frames, code, dm, audio } = synthesize(reading, model, opts);
  const { full, audit } = instrument(dm);
  let peak = 0;
  if (audio.length !== frames.length * 480 || audio.length !== full.length)
    throw Error("Audio lengths disagree");
  for (let i = 0; i < audio.length; i++) peak = Math.max(peak, Math.abs(audio[i]), Math.abs(full[i]));
  if (!Number.isFinite(peak)) throw Error("Non-finite output");
  const master = Math.min(1, 0.98 / Math.max(1e-10, peak));
  const pcm = (x) => wav(Float64Array.from(x, (v) => v * master)).bytes;
  mkdirSync(root, { mode: 0o700 });
  const save = (file, bytes) => writeFileSync(join(root, file), bytes, { mode: 0o600, flag: "wx" });
  save(".gitignore", "*\n");
  save("body.akina", dm.score);
  save("body.dm02", dm.bytes);
  save("voice.koe", code);
  save("genesis.wav", pcm(audio));
  save("akina.wav", pcm(full));
  save(
    "trace.json",
    JSON.stringify({
      model_sha256,
      text: reading,
      ...opts,
      events,
      master,
      pitch_hz: frames.map((q) => q?.hz || 0),
      level_db: frames.map((q) => q?.row[140] ?? -160),
      dm02: dm.audit,
      render: audit,
    }) + "\n",
  );
  return { hops: frames.length, peak, gain: master, clamped: dm.audit.bounded.length };
}
