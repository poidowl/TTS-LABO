// Does the shared RNG change the *unvoiced* branch after a pitch-only edit?
// Instrument one verified renderer in memory. Consume every native draw even
// when replaying a matched angle so the rest of the instrument is untouched.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseDm02Bytes, separateDm02 } from "../../../akina/neon/codec.mjs";
import { pathToFileURL } from "node:url";

const src = readFileSync(new URL("../../../akina/neon/codec.mjs", import.meta.url), "utf8").replaceAll(
  "\r\n",
  "\n",
);
const sha = (b) => createHash("sha256").update(b).digest("hex");
const stamp = sha(src);
const marker = "const theta = rng() * TWO_PI;";
if (
  stamp !== "310902383148829e26fa0f7122348068f105cfa67775352b0e606caabfb32d2a" ||
  src.split(marker).length !== 2
)
  throw Error("Verify local OLA implementation before use");
const patched = src.replace(marker, "const theta = options.angle(i,bin,rng() * TWO_PI);");
const tapped = await import("data:text/javascript;base64," + Buffer.from(patched).toString("base64"));

function summary(stems) {
  return Object.fromEntries(Object.entries(stems).map(([k, t]) => [k, sha(t)]));
}

function compareTracks(a, b) {
  const diff = [];
  for (let i = 0; i < a.length; i += 480) {
    let sum = 0;
    for (let j = i; j < i + 480; j++) sum += (a[j] - b[j]) ** 2;
    diff.push(Math.sqrt(sum / 480));
  }
  return diff;
}

export function pair(left, right, seed = 20260419) {
  const n = parseDm02Bytes(left).rows.length;
  if (n !== parseDm02Bytes(right).rows.length || !left.subarray(0, 16).equals(right.subarray(0, 16)))
    throw Error("Layout changed");
  const changed = [];
  for (let i = 0; i < n; i++) {
    const p = 16 + 8 * i;
    if (
      !left.subarray(p + 2, p + 8).equals(right.subarray(p + 2, p + 8)) ||
      (left.readUInt16LE(p) === 0) !== (right.readUInt16LE(p) === 0)
    )
      throw Error("Expected only a pitch edit");
    if (left.readUInt16LE(p) !== right.readUInt16LE(p)) changed.push(i);
  }
  const angles = Array(n);
  const kept = tapped.separateDm02(left, {
    seed,
    angle(i, b, t) {
      (angles[i] ??= []).push({ b, t });
      return t;
    },
  });
  const base = summary(kept.stems);
  const a = kept.out;
  const old = kept.stems.unv_ola;
  // Avoid retaining six full-length stem arrays across the next calls.
  kept.stems = null;
  const native = separateDm02(right, { seed });
  const cap = summary(native.stems);
  const b = native.out;
  const unvoiced = compareTracks(old, native.stems.unv_ola);
  native.stems = null;
  const counts = new Uint32Array(n);
  const diff = new Uint32Array(n);
  const control = tapped.separateDm02(right, {
    seed,
    angle(i, k, t) {
      const ref = angles[i]?.[counts[i]++];
      if (!ref || ref.b !== k) throw Error("Different OLA bin support");
      if (ref.t !== t) diff[i]++;
      return ref.t;
    },
  });
  if (counts.some((v, i) => v !== (angles[i]?.length || 0))) throw Error("Missing OLA draws");
  const matched = summary(control.stems);
  if (kept.clipSamples || native.clipSamples || control.clipSamples) throw Error("Nonlinear comparison");
  for (const k of Object.keys(matched)) {
    if (matched[k] !== (k === "unv_ola" ? base : cap)[k]) throw Error("Control mismatch on " + k);
  }
  const delta = compareTracks(b, control.out);
  const meta = {
    seed,
    codec: stamp,
    source: sha(left),
    edited: sha(right),
    changed,
    stems: { neon: base, cap, matched },
    count: [...counts],
    diff: [...diff],
    unvoiced,
    delta,
    matched_pcm: sha(control.out),
    first_delta: delta.findIndex((x) => x !== 0),
    angle_frames: counts.filter((n) => n > 0).length,
    angle_changed: diff.filter((n) => n > 0).length,
    bins: counts.reduce((a, b) => a + b, 0),
    bin_changed: diff.reduce((a, b) => a + b, 0),
  };
  return { a, b, c: control.out, meta };
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const result = pair(...process.argv.slice(2, 4).map((p) => readFileSync(p)));
  process.stdout.write(JSON.stringify(result.meta) + "\n");
  for (const x of [result.a, result.b, result.c]) process.stdout.write(Buffer.from(x.buffer));
}
