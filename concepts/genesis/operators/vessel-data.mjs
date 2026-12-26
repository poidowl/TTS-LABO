// Private, offline adapter for the MoraPlan kit. Never include file names,
// utterances or parsed JSON fragments in diagnostics.
import {
  constants, closeSync, fstatSync, lstatSync, mkdirSync, openSync, readdirSync,
  readFileSync, realpathSync, writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { basename, dirname, join, resolve } from "node:path";

function check(ok) {
  if (!ok) throw Error("Invalid input");
}

function directory(dir) {
  check(typeof dir === "string" && dir && !dir.split("/").includes(".."));
  const path = resolve(dir);
  check(realpathSync.native(path) === path && lstatSync(path).isDirectory());
  return path;
}

function read(dir, name) {
  const fd = openSync(join(dir, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    check(fstatSync(fd).isFile());
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

const utf8 = new TextDecoder("utf-8", { fatal: true });
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

function pcm16(b, n) {
  const tag = at => b.toString("latin1", at, at + 4);
  const u16 = at => b.readUInt16LE(at);
  const u32 = at => b.readUInt32LE(at);
  check(tag(0) === "RIFF" && u32(4) + 8 === b.length && tag(8) === "WAVE");
  let fmt = false, start = 0;
  for (let i = 12; i < b.length;) {
    const len = u32(i + 4), p = i + 8;
    check(p + len + (len & 1) <= b.length);
    if (tag(i) === "fmt ") {
      check(!fmt && len >= 16 && u16(p) === 1 && u16(p + 2) === 1 &&
        u32(p + 4) === 24000 && u32(p + 8) === 48000 &&
        u16(p + 12) === 2 && u16(p + 14) === 16);
      fmt = true;
    } else if (tag(i) === "data") {
      check(fmt && !start && len === 2 * n);
      start = p;
    }
    i = p + len + (len & 1);
  }
  check(start);
  const pcm = new Float32Array(n);
  for (let i = 0; i < n; i++) pcm[i] = b.readInt16LE(start + 2 * i) / 32768;
  return pcm;
}

// Python round in fit_mora.py rounds half ticks to even.
function ticks(x) {
  const i = Math.floor(x);
  return x - i === 0.5 ? i + (i % 2) : Math.round(x);
}

function item(dir, stem) {
  const d = JSON.parse(utf8.decode(read(dir, stem + ".json")));
  check(typeof d.text === "string" && d.text.trim() && Number.isSafeInteger(d.n) && d.n > 0);
  const exact = Object.hasOwn(d, "sample_rows");
  check(exact !== Object.hasOwn(d, "rows"));
  const list = exact ? d.sample_rows : d.rows;
  check(Array.isArray(list) && list.length);
  let end = 0;
  const rows = list.map(row => {
    check(Array.isArray(row) && row.length === 2);
    const [phone, duration] = row;
    check(typeof phone === "string" && phone.trim() && Number.isFinite(duration) && duration >= 0);
    const lo = end;
    end += exact ? duration : ticks(duration * 93.75) * 256;
    check(Number.isSafeInteger(end) && end <= d.n);
    return { phone, lo, hi: end };
  });
  check(end === d.n);
  return { text: d.text, pcm: pcm16(read(dir, stem + ".wav"), d.n), rows };
}

export function readSet(dir) {
  try {
    dir = directory(dir);
    const files = readdirSync(dir);
    let stems;
    if (files.includes("groups.jsonl")) {
      stems = utf8.decode(read(dir, "groups.jsonl")).split(/\r?\n/).filter(s => s.trim()).flatMap(s => {
        const group = JSON.parse(s);
        check(Array.isArray(group) && group.length);
        return group;
      });
    } else {
      stems = [...new Set(files.filter(s => /\.(json|wav)$/.test(s)).map(s => s.slice(0, s.lastIndexOf("."))))].sort();
    }
    check(stems.length && new Set(stems).size === stems.length);
    return stems.map(stem => {
      check(typeof stem === "string" && stem.split("/").every(part => /^[A-Za-z0-9_-]+$/.test(part)));
      return item(directory(join(dir, dirname(stem))), basename(stem));
    });
  } catch {
    throw Error("Invalid private set. Check manifest, pairs, timing and 24 kHz mono PCM16 format.");
  }
}

function outputPath(dir) {
  check(typeof dir === "string" && dir && !dir.split("/").includes(".."));
  const parent = directory(dirname(dir));
  check(basename(dir) && basename(dir) !== "." && basename(dir) !== ".git");
  const exists = path => lstatSync(path, { throwIfNoEntry: false }) !== undefined;
  for (let d = parent;; d = dirname(d)) {
    check(!exists(join(d, ".git")));
    check(!["HEAD", "objects", "refs"].every(name => exists(join(d, name))));
    if (d === dirname(d)) break;
  }
  return join(parent, basename(dir));
}

function encode(obj) {
  return JSON.stringify(obj, (_, value) => {
    if (typeof value === "number") check(Number.isFinite(value));
    check(value !== undefined);
    return value;
  }) + "\n";
}

export function savePair(baseDir, outDir, profile, expectedVoice) {
  return writePair(baseDir, outDir, "vesselResidual", profile, expectedVoice);
}

export function saveMoraPair(baseDir, outDir, plan, expectedVoice) {
  check(plan?.version === 1 && plan.weights?.p && plan.weights?.u);
  return writePair(baseDir, outDir, "moraPlan", plan, expectedVoice);
}

function writePair(baseDir, outDir, field, profile, expectedVoice) {
  try {
    const dir = directory(baseDir), dest = outputPath(outDir);
    const laws = read(dir, "voice.laws.json"), scales = read(dir, "units.json");
    check(sha(laws) === expectedVoice.modelHash && sha(scales) === expectedVoice.unitsHash);
    const model = JSON.parse(utf8.decode(laws)), units = JSON.parse(utf8.decode(scales));
    check(model && typeof model === "object" && !Array.isArray(model));
    check(units.model === expectedVoice.modelHash && units.unit);
    check(profile && typeof profile === "object" && !Array.isArray(profile));
    model[field] = profile;
    const data = encode(model);
    units.model = sha(data);
    const source = encode(units);
    mkdirSync(dest, { mode: 0o700 });
    const write = (name, text) => writeFileSync(join(dest, name), text, { flag: "wx", mode: 0o600 });
    write(".gitignore", "*\n");
    write("voice.laws.json", data);
    write("units.json", source);
    return { modelHash: units.model, unitsHash: sha(source) };
  } catch {
    throw Error("Cannot save private pair. Check pinned source, profile and new destination outside Git.");
  }
}
