#!/usr/bin/env node
/**
 * Standalone zero-dependency CLI for the Genesis Vocal Operator Algebra
 * & Spatio-Temporal Persona Vessel Foundry (`genesis.vessel.v1`).
 *
 * Subcommands:
 *   list
 *   inspect <vessel-spec-or-json>
 *   export  <vessel-spec-or-json> --out <path.vessel.json>
 *   say     <kana> [--vessel <spec-or-json>] [--codec fs132|fs52|dm02] --out <path.wav|.koe|.dm02>
 *   extract <input.wav> [--name <label>] --out <output.vessel.json>
 *   relative <source-spec-or-json> <target-spec-or-json> --out <rel.vessel.json>
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BUILT_IN_VESSELS,
  SR,
  TrajectoryOp,
  VesselOp,
  auditVesselPrivacy,
  extractPersonaVessel,
  projectAkinaDm02,
  projectFs01_132,
  projectFs01_52,
  renderAkinaNeon,
  renderSparkless132,
  renderSparkless52,
  resolveVessel,
} from "./index.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../../..");

// --- Self-contained RIFF WAV PCM16 / Float32 encoder & decoder ---

function encodeWavPcm16(samples, sr = SR) {
  const n = samples.length;
  const buf = Buffer.allocUnsafe(44 + n * 2);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const v = Math.max(-1.0, Math.min(1.0, samples[i]));
    buf.writeInt16LE(Math.round(v < 0 ? v * 32768 : v * 32767), 44 + i * 2);
  }
  return buf;
}

function decodeWavMono(buf) {
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("Unsupported or invalid RIFF/WAVE file");
  }
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataStart = -1;
  let dataLen = 0;
  let off = 12;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === "fmt " && size >= 16) {
      audioFormat = buf.readUInt16LE(body);
      channels = buf.readUInt16LE(body + 2);
      sampleRate = buf.readUInt32LE(body + 4);
      bitsPerSample = buf.readUInt16LE(body + 14);
    } else if (id === "data") {
      dataStart = body;
      dataLen = Math.min(size, buf.length - body);
      break;
    }
    off = body + size + (size & 1);
  }
  if (dataStart < 0 || channels < 1 || sampleRate <= 0) {
    throw new Error("WAV file missing valid fmt/data chunks");
  }
  const bytesPerSample = bitsPerSample >> 3;
  const frameSize = bytesPerSample * channels;
  const nFrames = Math.floor(dataLen / frameSize);
  const out = new Float64Array(nFrames);
  for (let i = 0; i < nFrames; i++) {
    let sum = 0.0;
    const base = dataStart + i * frameSize;
    for (let ch = 0; ch < channels; ch++) {
      const p = base + ch * bytesPerSample;
      if (audioFormat === 1 && bitsPerSample === 16) {
        sum += buf.readInt16LE(p) / 32768.0;
      } else if (audioFormat === 1 && bitsPerSample === 24) {
        const b0 = buf[p];
        const b1 = buf[p + 1];
        const b2 = buf[p + 2];
        let val = (b2 << 16) | (b1 << 8) | b0;
        if (val & 0x800000) val -= 0x1000000;
        sum += val / 8388608.0;
      } else if (audioFormat === 1 && bitsPerSample === 32) {
        sum += buf.readInt32LE(p) / 2147483648.0;
      } else if (audioFormat === 3 && bitsPerSample === 32) {
        sum += buf.readFloatLE(p);
      } else {
        throw new Error(`Unsupported WAV encoding: format=${audioFormat} bits=${bitsPerSample}`);
      }
    }
    out[i] = sum / channels;
  }
  return { samples: out, sampleRate };
}

function loadVesselSpec(spec) {
  if (!spec) return BUILT_IN_VESSELS.neutral;
  if (fs.existsSync(spec) && fs.statSync(spec).isFile()) {
    return VesselOp.fromJSON(JSON.parse(fs.readFileSync(spec, "utf8")));
  }
  return resolveVessel(spec);
}

function ensureOutsideRepoForBinary(outPath) {
  const abs = path.resolve(outPath);
  if (/\.(wav|koe|koep|dm02|zip)$/i.test(abs)) {
    const rel = path.relative(REPO_ROOT, abs);
    if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
      throw new Error(
        `Refusing to write audio/binary file inside TTS-LABO repo (${outPath}). Choose a path outside the repo (e.g. /tmp).`,
      );
    }
  }
}

function parseFlags(args) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const v = args[i + 1];
      if (v === undefined || v.startsWith("--")) {
        flags[k] = true;
      } else {
        flags[k] = v;
        i++;
      }
    } else {
      pos.push(a);
    }
  }
  return { pos, flags };
}

function usage() {
  console.log(`Usage: node concepts/genesis/operators/cli.mjs <command> [options]

Commands:
  list                                                     List built-in 0 KB Persona Vessels
  inspect <vessel-spec|path.vessel.json>                   Show coordinates & privacy audit
  export  <vessel-spec|path.vessel.json> --out <file>      Export genesis.vessel.v1 JSON
  say     <kana> [--vessel <spec|json>] [--codec fs132|fs52|dm02] --out <file>
  extract <input.wav> [--name <label>] --out <file>        Blindly extract vessel JSON from WAV
  relative <source> <target> --out <file>                  Compute V_A^-1 ▷ V_B relative vessel`);
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === "-h" || cmd === "--help") {
    usage();
    return;
  }
  const { pos, flags } = parseFlags(rest);

  if (cmd === "list") {
    for (const [id, v] of Object.entries(BUILT_IN_VESSELS)) {
      const doc = v.toJSON();
      const audit = auditVesselPrivacy(doc);
      console.log(
        `${id.padEnd(15)} λ=${v.lambda.toFixed(2)}  Δα=${(v.dAlpha >= 0 ? "+" : "") + v.dAlpha.toFixed(2)}  ` +
          `pitch=${(v.pitchMeanSt >= 0 ? "+" : "") + v.pitchMeanSt.toFixed(1)}st  ` +
          `speed=${Math.exp(v.logSpeed).toFixed(2)}x  (${audit.byteLength} B)  ${v.description}`,
      );
    }
    return;
  }

  if (cmd === "inspect") {
    const v = loadVesselSpec(pos[0]);
    const doc = v.toJSON();
    const audit = auditVesselPrivacy(doc);
    console.log(JSON.stringify({ vessel: doc, privacyAudit: audit }, null, 2));
    return;
  }

  if (cmd === "export") {
    const outPath = flags.out;
    if (!pos[0] || !outPath) throw new Error("Usage: export <vessel-spec> --out <path.vessel.json>");
    const v = loadVesselSpec(pos[0]);
    const doc = v.toJSON();
    const audit = auditVesselPrivacy(doc);
    if (!audit.ok) throw new Error(`Privacy audit failed: ${audit.errors.join("; ")}`);
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(doc, null, 2) + "\n", "utf8");
    console.log(`Exported ${v.name} -> ${outPath} (${audit.byteLength} B, ${audit.dofCount} scalars, privacy OK)`);
    return;
  }

  if (cmd === "say") {
    const text = pos[0];
    const outPath = flags.out;
    const codec = String(flags.codec || "fs132").toLowerCase();
    if (!text || !outPath) {
      throw new Error("Usage: say <kana> [--vessel <spec|json>] [--codec fs132|fs52|dm02] --out <file>");
    }
    ensureOutsideRepoForBinary(outPath);
    const vessel = loadVesselSpec(flags.vessel || "neutral");
    const traj = TrajectoryOp.fromKana(text, { vessel });
    const { frames } = traj.toGenesisFrames();
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });

    let bytes;
    let wav;
    if (codec === "fs132") {
      bytes = projectFs01_132(frames);
      wav = renderSparkless132(bytes, { seed: 108 });
    } else if (codec === "fs52") {
      bytes = projectFs01_52(frames);
      wav = renderSparkless52(bytes, { seed: 108 });
    } else if (codec === "dm02") {
      const dm = projectAkinaDm02(frames);
      bytes = dm.bytes;
      wav = renderAkinaNeon(dm, { announcer: true }).full;
    } else {
      throw new Error(`Unsupported codec "${codec}" (expected fs132, fs52, or dm02)`);
    }

    if (/\.wav$/i.test(outPath)) {
      fs.writeFileSync(outPath, encodeWavPcm16(wav, SR));
    } else {
      fs.writeFileSync(outPath, bytes);
    }
    console.log(
      `Rendered "${text}" through [${vessel.name}] (${codec}, ${frames.length} hops, ${(frames.length * 0.01).toFixed(2)}s) -> ${outPath}`,
    );
    return;
  }

  if (cmd === "extract") {
    const inPath = pos[0];
    const outPath = flags.out;
    if (!inPath || !outPath) throw new Error("Usage: extract <input.wav> [--name <label>] --out <output.vessel.json>");
    const { samples, sampleRate } = decodeWavMono(fs.readFileSync(inPath));
    const v = extractPersonaVessel(samples, {
      sr: sampleRate,
      name: typeof flags.name === "string" ? flags.name : path.basename(inPath, path.extname(inPath)),
    });
    const doc = v.toJSON();
    const audit = auditVesselPrivacy(doc);
    if (!audit.ok) throw new Error(`Privacy audit failed: ${audit.errors.join("; ")}`);
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(doc, null, 2) + "\n", "utf8");
    console.log(
      `Extracted vessel [${v.name}] from ${inPath} (${sampleRate} Hz) -> ${outPath} (${audit.byteLength} B, ${audit.dofCount} scalars, privacy OK)`,
    );
    return;
  }

  if (cmd === "relative") {
    const outPath = flags.out;
    if (!pos[0] || !pos[1] || !outPath) {
      throw new Error("Usage: relative <source> <target> --out <rel.vessel.json>");
    }
    const vA = loadVesselSpec(pos[0]);
    const vB = loadVesselSpec(pos[1]);
    const rel = VesselOp.relative(vA, vB);
    const doc = rel.toJSON();
    const audit = auditVesselPrivacy(doc);
    if (!audit.ok) throw new Error(`Privacy audit failed: ${audit.errors.join("; ")}`);
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(doc, null, 2) + "\n", "utf8");
    console.log(`Computed relative vessel [${rel.name}] -> ${outPath} (${audit.byteLength} B, privacy OK)`);
    return;
  }

  throw new Error(`Unknown command "${cmd}"`);
}

main();
