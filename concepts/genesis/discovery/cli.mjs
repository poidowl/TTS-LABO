#!/usr/bin/env node
/**
 * Standalone CLI for Genesis Law Discovery & Operator Execution (`genesis.lawbook.v1`).
 *
 * Subcommands:
 *   discover [--mode ear|observation] [--wav <ref.wav> --kana <ref_kana>]
 *            [--rounds N] [--llm-endpoint <url> --llm-model <name>] --out <path.lawbook.json>
 *   inspect  <path.lawbook.json>
 *   say      <kana> --laws <path.lawbook.json> --out <out.wav|.koe>
 *   trace    <kana> --laws <path.lawbook.json>
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SR } from "../operators/index.mjs";
import { GenesisDiscoveryEngine, LawBook, auditLawBook } from "./core.mjs";
import { AlgebraicProposer, LoopbackLlmProposer } from "./proposers.mjs";
import {
  DEFAULT_EAR_HOLDOUT_KANA,
  DEFAULT_EAR_TRAIN_KANA,
  buildObservationEpisode,
  createVocalLawDomain,
  synthesizeWithVocalLawBook,
} from "./vocal_domain.mjs";
import {
  DEFAULT_DYNAMICS_HOLDOUT_EPISODES,
  createDiscoveryDomain,
  defaultEpisodesForDomain,
  listDiscoveryDomains,
} from "./index.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../../..");

function encodeWavPcm16(samples, sr = SR) {
  const n = samples.length;
  const buf = Buffer.allocUnsafe(44 + n * 2);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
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
      if (audioFormat === 1 && bitsPerSample === 16) sum += buf.readInt16LE(p) / 32768.0;
      else if (audioFormat === 3 && bitsPerSample === 32) sum += buf.readFloatLE(p);
      else throw new Error(`Unsupported WAV encoding format=${audioFormat} bits=${bitsPerSample}`);
    }
    out[i] = sum / channels;
  }
  return { samples: out, sampleRate };
}

function ensureOutsideRepoForBinary(outPath) {
  const abs = path.resolve(outPath);
  if (/\.(wav|koe|koep|dm02|zip)$/i.test(abs)) {
    const rel = path.relative(REPO_ROOT, abs);
    if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
      throw new Error(`Refusing to write audio/binary inside TTS-LABO repo: ${outPath}`);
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
      if (v === undefined || v.startsWith("--")) flags[k] = true;
      else {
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
  console.log(`Usage: node concepts/genesis/discovery/cli.mjs <command> [options]

Commands:
  domains
  discover [--domain vocal_operators|coupled_oscillator] [--mode ear|observation]
           [--wav <ref.wav> --kana <kana>] [--rounds N]
           [--llm-endpoint <http://127.0.0.1:...> --llm-model <m>] --out <out.lawbook.json>
  inspect  <file.lawbook.json>
  run      <file.lawbook.json> [kana]
  say      <kana> --laws <file.lawbook.json> --out <out.wav|.koe>
  trace    <kana> --laws <file.lawbook.json>`);
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === "-h" || cmd === "--help") {
    usage();
    return;
  }
  const { pos, flags } = parseFlags(rest);

  if (cmd === "domains") {
    console.log(JSON.stringify(listDiscoveryDomains(), null, 2));
    return;
  }

  if (cmd === "discover") {
    const domainName = String(flags.domain || "vocal_operators");
    const mode = String(flags.mode || "ear");
    const rounds = Number(flags.rounds || (domainName === "coupled_oscillator" ? 5 : 6));
    const outPath = flags.out;
    if (!outPath) throw new Error("Usage: discover [--domain vocal_operators|coupled_oscillator] [--mode ear|observation] --out <path.lawbook.json>");
    const domain = createDiscoveryDomain(domainName, { mode });
    let train;
    let holdout;
    if (domainName === "vocal_operators" && mode === "observation") {
      if (!flags.wav || !flags.kana) {
        throw new Error("Observation mode requires --wav <ref.wav> --kana <ref_kana>");
      }
      const { samples, sampleRate } = decodeWavMono(fs.readFileSync(flags.wav));
      const ep = buildObservationEpisode({ id: "obs0", kana: String(flags.kana), pcm: samples, sr: sampleRate });
      train = [ep];
      holdout = [{ id: "hold0", kana: "きいて、できた！", target: ep.target }];
    } else if (domainName === "vocal_operators") {
      train = DEFAULT_EAR_TRAIN_KANA.map((kana, i) => ({ id: `t${i}`, kana }));
      holdout = DEFAULT_EAR_HOLDOUT_KANA.map((kana, i) => ({ id: `h${i}`, kana }));
    } else {
      const eps = defaultEpisodesForDomain(domainName);
      train = eps.train;
      holdout = eps.holdout;
    }

    const proposer = flags["llm-model"]
      ? new LoopbackLlmProposer({
          endpoint: String(flags["llm-endpoint"] || "http://127.0.0.1:11434/v1/chat/completions"),
          model: String(flags["llm-model"]),
        })
      : new AlgebraicProposer({ topK: 6 });

    const engine = new GenesisDiscoveryEngine({
      domain,
      proposer,
      mdlWeight: domainName === "coupled_oscillator" ? 0.002 : 0.004,
      minGain: domainName === "coupled_oscillator" ? 0.008 : 0.01,
      maxRules: 10,
    });
    const res = await engine.discover({ train, holdout, rounds });
    const doc = res.lawBook.toJSON();
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(doc, null, 2) + "\n", "utf8");
    console.log(
      `Discovered ${doc.rules.length} rules on ${domainName} (${res.audit.byteLength} B, audit OK=${res.audit.ok}) | ` +
        `train ${res.baseline.trainLoss} -> ${res.final.trainLoss} | ` +
        `holdout ${res.baseline.holdoutLoss} -> ${res.final.holdoutLoss} -> ${outPath}`,
    );
    return;
  }

  if (cmd === "inspect") {
    if (!pos[0]) throw new Error("Usage: inspect <path.lawbook.json>");
    const doc = JSON.parse(fs.readFileSync(pos[0], "utf8"));
    const audit = auditLawBook(doc);
    console.log(JSON.stringify({ audit, lawBook: doc }, null, 2));
    return;
  }

  if (cmd === "run") {
    if (!pos[0]) throw new Error("Usage: run <path.lawbook.json> [kana]");
    const lawBook = LawBook.fromJSON(JSON.parse(fs.readFileSync(pos[0], "utf8")));
    const domain = createDiscoveryDomain(lawBook.domain, { mode: "ear" });
    if (lawBook.domain === "vocal_operators") {
      const kana = pos[1] || "あきなのこえ、きこえる？";
      const exec = domain.executeProgram(lawBook, kana, { renderAudio: false });
      console.log(JSON.stringify({ domain: lawBook.domain, kana, hops: exec.frames.length, trace: exec.trace }, null, 2));
    } else {
      const ep = DEFAULT_DYNAMICS_HOLDOUT_EPISODES[0];
      const exec = domain.executeProgram(lawBook, ep, { fast: false });
      console.log(JSON.stringify({
        domain: lawBook.domain,
        episode: ep.id,
        loss: Number(exec.loss.toFixed(5)),
        energy: exec.energy,
        maxForce: exec.maxForce,
        maxJerk: exec.maxJerk,
        maxSway: exec.maxSway,
        finalErr: exec.finalErr,
        trace: exec.trace,
      }, null, 2));
    }
    return;
  }

  if (cmd === "say") {
    const kana = pos[0];
    const lawsPath = flags.laws;
    const outPath = flags.out;
    if (!kana || !lawsPath || !outPath) {
      throw new Error("Usage: say <kana> --laws <path.lawbook.json> --out <out.wav|.koe>");
    }
    ensureOutsideRepoForBinary(outPath);
    const lawBook = LawBook.fromJSON(JSON.parse(fs.readFileSync(lawsPath, "utf8")));
    const res = synthesizeWithVocalLawBook(kana, lawBook);
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    if (/\.wav$/i.test(outPath)) fs.writeFileSync(outPath, encodeWavPcm16(res.wav, SR));
    else fs.writeFileSync(outPath, res.fs132);
    console.log(
      `Executed ${lawBook.rules.length} rules on "${kana}" (${res.frames.length} hops, SOLO=${res.mimiSolo}) -> ${outPath}`,
    );
    return;
  }

  if (cmd === "trace") {
    const kana = pos[0];
    const lawsPath = flags.laws;
    if (!kana || !lawsPath) throw new Error("Usage: trace <kana> --laws <path.lawbook.json>");
    const lawBook = LawBook.fromJSON(JSON.parse(fs.readFileSync(lawsPath, "utf8")));
    const domain = createVocalLawDomain({ mode: "ear" });
    const exec = domain.executeProgram(lawBook, kana, { renderAudio: false });
    console.log(JSON.stringify({ hops: exec.frames.length, trace: exec.trace }, null, 2));
    return;
  }

  throw new Error(`Unknown command "${cmd}"`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
