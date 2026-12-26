#!/usr/bin/env node
/**
 * Genesis Quickstart CLI — 100% pure-JS FS01 + Sparkless instant-speak & progressive fit.
 *
 * Usage:
 *   node genesis.mjs say [text] [--voice orphan|hidamari|blend|vessel.json] [--laws default|file.json]
 *                               [--out out/genesis.wav] [--no-play] [--trace] [--json]
 *   node genesis.mjs fit <wav-or-dir...> [--kana <reading1|reading2|...>] [--base <existing.vessel.json>]
 *                                        [--weight 0.5] [--name my_voice] [--rounds 4]
 *                                        [--out-vessel out/my.vessel.json] [--out-laws out/my.lawbook.json]
 *   node genesis.mjs discover [--mode ear] [--rounds 4] [--llm-endpoint http://127.0.0.1:11434/v1/chat/completions]
 *                             [--llm-model local] [--out out/discovered.lawbook.json]
 *   node genesis.mjs voices
 *   node genesis.mjs inspect <file.json>
 *   node genesis.mjs pack <target-dir>
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { encodeWav } from "../../../src/wav.mjs";
import { auditLawBook } from "../discovery/core.mjs";
import { auditVesselPrivacy } from "../operators/vessel.mjs";
import { DEFAULT_SENTENCE } from "./reading.mjs";
import {
  DEFAULT_LAWBOOK_PATH,
  DEFAULT_VESSEL_PATH,
  discoverQuickstartLaws,
  fitLocalVoice,
  listBuiltinVoices,
  speakGenesis,
} from "./engine.mjs";
import { packStandaloneGenesis } from "./pack.mjs";

const CREDIT = "Genesis — FS01 + Sparkless · 0 WASM · 0 recordings · 0 neural weights (MIT, poidowl)";

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function tryPlay(wavPath) {
  const candidates = process.platform === "darwin"
    ? [["afplay", [wavPath]]]
    : [];
  candidates.push(
    ["ffplay", ["-nodisp", "-autoexit", "-loglevel", "error", wavPath]],
    ["aplay", ["-q", wavPath]],
    ["paplay", [wavPath]],
  );
  for (const [cmd, args] of candidates) {
    const check = spawnSync("which", [cmd], { stdio: "ignore" });
    if (check.status === 0) {
      const res = spawnSync(cmd, args, { stdio: "inherit" });
      if (res.status === 0) return true;
    }
  }
  return false;
}

function printHelp() {
  console.log(`Genesis Quickstart (FS01 + Sparkless · 0 WASM · 0 recordings · 0 neural weights)

Commands:
  say [text]                 Speak instantly via FS01 (132 B/10ms) + Sparkless v2 (default voice: orphan)
    --voice <spec|path>      orphan (default), hidamari, blend (orphan:0.6+yorukaze:0.4), or .vessel.json
    --laws <default|path>    default | empty | path to .lawbook.json
    --renderer fs01          Sole synthesis backend (FS01 + Sparkless v2, 48 kHz)
    --out <path.wav>         Output WAV path (default: out/genesis-quickstart.wav)
    --trace                  Print per-segment causal rule-firing trace
    --json                   Print JSON summary
    --no-play                Skip audio playback

  fit <wav-or-dir...>        Extract/refine ~700 B .vessel.json (+ optional .lawbook.json) from 1+ WAVs
    --kana <reading|...>     Optional kana transcript(s) ('|' separated, or sidecar .txt next to each WAV)
    --base <vessel.json>     Optional existing .vessel.json for progressive geodesic refinement
    --weight <0..1>          Optional refinement blend weight when --base is specified
    --name <id>              Persona vessel name
    --rounds <n>             Discovery rounds when transcripts are provided (default: 4)
    --out-vessel <path>      Output vessel JSON (default: out/custom.vessel.json)
    --out-laws <path>        Output lawbook JSON (default: out/custom.lawbook.json)

  discover                   Run 5-gate Anti-Goodhart law discovery from flat metronome baseline
    --mode <ear>             Discovery mode (default: ear)
    --rounds <n>             Discovery rounds (default: 4)
    --llm-endpoint <url>     Optional loopback-only OpenAI-compatible URL (127.0.0.1/localhost/::1)
    --llm-model <name>       Local model name
    --out <path>             Output lawbook JSON (default: out/discovered.lawbook.json)

  voices                     List built-in 0 KB persona vessels
  inspect <file.json>        Run privacy / anti-parrot audit on a .lawbook.json or .vessel.json
  pack <target-dir>          Export a standalone zero-dependency pure-JS Genesis repository`);
}

async function main() {
  const [, , cmd, ...rest] = process.argv;
  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") {
    printHelp();
    return;
  }

  const { positional, flags } = parseArgs(rest);

  if (cmd === "voices") {
    const voices = listBuiltinVoices();
    if (flags.json) {
      console.log(JSON.stringify(voices, null, 2));
      return;
    }
    console.log("Built-in 0 KB Persona Vessels (genesis.vessel.v1):");
    for (const v of voices) {
      console.log(`  - ${v.id.padEnd(20)} ${v.description} (${v.bytes} B)`);
    }
    console.log("\nBlend example: --voice orphan:0.65+yorukaze:0.35");
    return;
  }

  if (cmd === "inspect") {
    const target = positional[0];
    if (!target) throw new Error("inspect expects a JSON file path");
    const doc = JSON.parse(fs.readFileSync(path.resolve(target), "utf8"));
    const isLawBook = doc.schema === "genesis.lawbook.v1";
    const isVessel = doc.schema === "genesis.vessel.v1";
    if (!isLawBook && !isVessel) {
      throw new Error(`Unknown schema '${doc.schema}'. Expected genesis.lawbook.v1 or genesis.vessel.v1.`);
    }
    const audit = isLawBook ? auditLawBook(doc) : auditVesselPrivacy(doc);
    console.log(JSON.stringify({ schema: doc.schema, file: target, audit, doc }, null, 2));
    if (!audit.ok) process.exitCode = 1;
    return;
  }

  if (cmd === "pack") {
    const target = positional[0];
    if (!target) throw new Error("pack expects a target directory path");
    const res = packStandaloneGenesis(path.resolve(target));
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === "discover") {
    const rounds = Math.max(1, Number(flags.rounds ?? 4));
    const res = await discoverQuickstartLaws({
      mode: String(flags.mode ?? "ear"),
      rounds,
      llmEndpoint: flags["llm-endpoint"] ? String(flags["llm-endpoint"]) : null,
      llmModel: flags["llm-model"] ? String(flags["llm-model"]) : "local-model",
    });
    const outPath = path.resolve(String(flags.out ?? "out/discovered.lawbook.json"));
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(res.lawBook.toJSON(), null, 2) + "\n", "utf8");
    const summary = {
      saved: outPath,
      bytes: res.audit.byteLength,
      auditOk: res.audit.ok,
      rules: res.lawBook.rules.length,
      trainLoss: [res.baseline.trainLoss, res.final.trainLoss],
      holdoutLoss: [res.baseline.holdoutLoss, res.final.holdoutLoss],
      notes: res.notes,
    };
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  if (cmd === "fit") {
    if (!positional.length) throw new Error("fit expects one or more local WAV file or directory paths");
    const res = await fitLocalVoice(
      positional.map((p) => path.resolve(p)),
      {
        kana: flags.kana ? String(flags.kana) : null,
        baseVessel: flags.base ? path.resolve(String(flags.base)) : null,
        blendWeight: flags.weight !== undefined ? Number(flags.weight) : null,
        name: String(flags.name ?? "custom_voice"),
        rounds: Math.max(1, Number(flags.rounds ?? 4)),
      },
    );
    const outVessel = path.resolve(String(flags["out-vessel"] ?? "out/custom.vessel.json"));
    const outLaws = path.resolve(String(flags["out-laws"] ?? "out/custom.lawbook.json"));
    fs.mkdirSync(path.dirname(outVessel), { recursive: true });
    fs.mkdirSync(path.dirname(outLaws), { recursive: true });
    fs.writeFileSync(outVessel, JSON.stringify(res.vessel.toJSON(), null, 2) + "\n", "utf8");
    fs.writeFileSync(outLaws, JSON.stringify(res.lawBook.toJSON(), null, 2) + "\n", "utf8");
    console.log(JSON.stringify({
      clipCount: res.clipCount,
      totalDurationSec: res.totalDurationSec,
      episodeCount: res.episodeCount,
      savedVessel: outVessel,
      vesselBytes: res.vesselAudit.byteLength,
      vesselAuditOk: res.vesselAudit.ok,
      savedLaws: outLaws,
      lawBookBytes: res.lawBookAudit.byteLength,
      lawBookAuditOk: res.lawBookAudit.ok,
      lawSource: res.lawSource,
      ruleCount: res.lawBook.rules.length,
      next: `node genesis.mjs say --voice ${outVessel} --laws ${outLaws}`,
    }, null, 2));
    return;
  }

  if (cmd === "say") {
    const text = positional.length ? positional.join(" ") : DEFAULT_SENTENCE;
    const renderer = String(flags.renderer ?? "fs01").toLowerCase();
    const res = speakGenesis(text, {
      voice: flags.voice ? String(flags.voice) : DEFAULT_VESSEL_PATH,
      laws: flags.laws ? String(flags.laws) : DEFAULT_LAWBOOK_PATH,
      renderer,
      seed: flags.seed ? Number(flags.seed) : 108,
    });
    const defaultOut = positional.length ? "out/genesis-custom.wav" : "out/genesis-quickstart.wav";
    const outPath = path.resolve(String(flags.out ?? defaultOut));
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, encodeWav(res.wav, res.sampleRate));

    if (flags.json) {
      console.log(JSON.stringify({
        saved: outPath,
        text: res.text,
        reading: res.reading,
        renderer: res.renderer,
        durationSec: res.durationSec,
        sampleRate: res.sampleRate,
        encodedBytes: res.encodedBytes,
        vessel: res.vessel.name,
        vesselBytes: res.vesselAudit.byteLength,
        lawBookRules: res.lawBook.rules.length,
        lawBookBytes: res.lawBookAudit.byteLength,
        mimiSolo: res.metrics.mimiSolo,
        crossBandLink: res.metrics.crossBandLink,
        trace: flags.trace ? res.trace : undefined,
      }, null, 2));
    } else {
      console.log(text);
      console.log(`読み: ${res.reading}`);
      console.log(`保存: ${outPath} (${res.durationSec.toFixed(2)}s, ${res.sampleRate} Hz, FS01+SPARKLESS)`);
      console.log(`器: ${res.vessel.name} (${res.vesselAudit.byteLength} B) | 規則: ${res.lawBook.rules.length} 本 (${res.lawBookAudit.byteLength} B) | MIMI SOLO: ${res.metrics.mimiSolo} | Link: ${res.metrics.crossBandLink.status}`);
      if (flags.trace) {
        console.log("\n因果発火トレース:");
        for (const t of res.trace) {
          const firedStr = t.fired.map((f) => `${f.id}=${f.value}`).join(", ") || "—";
          console.log(`  ${t.symbol.padEnd(4)} hops=${String(t.hops).padStart(2)} dSt=${String(t.dSt ?? 0).padStart(6)} dDb=${String(t.dDb ?? 0).padStart(6)} | ${firedStr}`);
        }
      }
      if (!flags["no-play"] && !tryPlay(outPath)) {
        console.log("再生できるプレイヤーが見つからないため、保存ファイルを開いて聴いてください。");
      }
      console.log(`\n${CREDIT}`);
    }
    return;
  }

  throw new Error(`Unknown command '${cmd}'. Run with --help for usage.`);
}

main().catch((err) => {
  console.error(`エラー: ${err.message}`);
  process.exit(1);
});
