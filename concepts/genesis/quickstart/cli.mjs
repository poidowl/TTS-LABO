#!/usr/bin/env node
/**
 * Genesis Quickstart CLI — Full-Discharge pure-JS FS01 + Sparkless instant-speak & progressive fit.
 *
 * Usage:
 *   node genesis.mjs say [text] [--voice orphan|hidamari|blend|vessel.json] [--laws default|file.json]
 *                               [--voicelaws file.json] [--out out/genesis.wav] [--no-play] [--trace] [--json]
 *   node genesis.mjs fit <wav-or-dir...> [--kana <reading1|reading2|...>] [--base <existing.vessel.json>]
 *                                        [--base-voicelaws <existing.voicelaws.json>] [--weight 0.5]
 *                                        [--name my_voice] [--rounds 4]
 *                                        [--out-vessel out/my.vessel.json] [--out-laws out/my.lawbook.json]
 *                                        [--out-voicelaws out/my.voicelaws.json]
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
import { auditVesselFlowPrivacy } from "../operators/vessel_flow.mjs";
import { auditVoiceLaws } from "./voicelaws_fit.mjs";
import { DEFAULT_SENTENCE } from "./reading.mjs";
import {
  DEFAULT_LAWBOOK_PATH,
  DEFAULT_VESSEL_PATH,
  discoverQuickstartLaws,
  executeLawBookProgram,
  fitLocalVoice,
  listBuiltinVoices,
  listDiscoveryDomains,
  resolveQuickstartVessel,
  resolveQuickstartVoiceLaws,
  speakGenesis,
} from "./engine.mjs";
import {
  auditOperatorAlgebra,
  createDiscoveryDomain,
  defaultEpisodesForDomain,
  disassembleGbc,
  discoverBytecodeLaws,
  inventMacroOperators,
  simplifyLawBook,
} from "../discovery/index.mjs";
import {
  breedGvox,
  decodeGvox,
  encodeGvox,
  isGvoxSpell,
} from "./gvox.mjs";
import {
  DEFAULT_GVOX_PRESET_PATH,
  discoverWithBlood,
  getBloodStatus,
  invertWithBlood,
  runBloodTests,
  speakWithBlood,
  verifyWithBlood,
} from "./blood_bridge.mjs";
import { packStandaloneGenesis } from "./pack.mjs";

const CREDIT = "Genesis — FS01 + Sparkless v2 · GVOX QR DNA · GBC v2 Autodiff · VesselFlow · Blood v0.0.23 · 0 WASM · 0 human recordings (MIT, poidowl)";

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
  console.log(`Genesis Quickstart (FS01 + Sparkless v2 · 524s synthetic laws · 0 WASM · 0 human recordings)

Commands:
  say [text]                 Speak instantly via FS01 (132 B/10ms) + Sparkless v2 (default voice: orphan)
    --voice <spec|path>      orphan (default), hidamari, blend (orphan:0.6+yorukaze:0.4), or .vessel.json
    --laws <default|path>    default | empty | path to .lawbook.json
    --voicelaws <path>       Optional custom Genesis v1 .voicelaws.json
    --flow <spec|path>       Optional Lie tangent flow (neutral|whisper_attack|warm_sigh|excited_swell|calm_settle|a:0.6+b:0.4|.json)
    --renderer fs01          Sole synthesis backend (FS01 + Sparkless v2, 48 kHz)
    --out <path.wav>         Output WAV path (default: out/genesis-quickstart.wav)
    --trace                  Print per-segment causal rule-firing trace
    --json                   Print JSON summary
    --no-play                Skip audio playback

  fit <wav-or-dir...>        Adapt .voicelaws.json ({U,A,P}) + ~700 B .vessel.json (+ .lawbook.json) from 1+ WAVs
    --kana <reading|...>     Optional kana transcript(s) ('|' separated, or sidecar .txt next to each WAV)
    --base <vessel.json>     Optional existing .vessel.json for progressive geodesic refinement
    --base-voicelaws <path>  Optional existing .voicelaws.json for continual {U,A,P} adaptation (auto-paired with --base)
    --weight <0..1>          Optional refinement blend weight when --base is specified
    --name <id>              Persona voice name
    --rounds <n>             Discovery rounds when transcripts are provided (0 skips LawBook search, default: 4)
    --out-vessel <path>      Output vessel JSON (default: out/custom.vessel.json)
    --out-laws <path>        Output lawbook JSON (default: out/custom.lawbook.json)
    --out-voicelaws <path>   Output adapted voicelaws JSON (default: out/custom.voicelaws.json)

  discover                   Run Anti-Goodhart symbolic law discovery from an empty baseline
    --domain <name>          vocal_operators (default) | coupled_oscillator
    --mode <ear|quickstart>  For vocal_operators: ear (default) | quickstart (FS01 + Sparkless ear)
    --rounds <n>             Discovery rounds (default: 4)
    --simplify               Run e-graph canonicalization & collinear rule merge on the discovered LawBook
    --invent-algebra         Mine recurring operator motifs and prove their algebraic axioms
    --out-algebra <path>     Optional output path for invented .algebra.json
    --llm-endpoint <url>     Optional loopback-only OpenAI-compatible URL (127.0.0.1/localhost/::1)
    --llm-model <name>       Local model name
    --out <path>             Output lawbook JSON (default: out/discovered.lawbook.json)

  run <file.lawbook.json>    Execute any discovered .lawbook.json (vocal or non-vocal) and print trace JSON
  domains                    List registered law-discovery domains
  voices                     List built-in 0 KB persona vessels
  inspect <file|gvox1:...>   Audit a .lawbook.json, .vessel.json, .vflow.json, .algebra.json, .voicelaws.json, or .gvox(.txt)
  genome compile             Compile {U,A,P} + vessel into a single-QR GVOX v1 genome (<= 2953 B)
    --voicelaws <path>       Input .voicelaws.json (default: orphan)
    --voice <spec|path>      Input vessel (default: anchorVessel or orphan)
    --name <id>              Genome voice ID
    --out <path>             Output vowel-free ASCII spell (default: out/voice.gvox.txt)
    --raw-out <path>         Optional raw binary .gvox output
  genome inspect <target>    Inspect a .gvox, .gvox.txt, or inline gvox1:... spell
  genome breed <a> <b>       Breed two GVOX genomes in latent eigen-Lie space
    --mix <0..1>             Interpolation weight (default: 0.5)
    --mutate <0..0.35>       Mutation amplitude (default: 0.0)
    --seed <n>               Deterministic RNG seed (default: 108)
    --name <id>              Offspring voice ID
    --out <path>             Output offspring spell (default: out/bred.gvox.txt)
  bytecode discover          Run GBC v2 differentiable 32-bit register bytecode discovery + e-graph decompiler
    --domain <name>          coupled_oscillator (default) | vocal_operators
    --mode <ear>             For vocal_operators: ear (default)
    --rounds <n>             Discovery rounds (default: 5)
    --islands <n>            Ring-migrating islands (default: 3)
    --pop <n>                Population per round (default: 24)
    --seed <n>               RNG seed (default: 108)
    --out <path>             Output decompiled LawBook JSON (default: out/gbc.lawbook.json)
  blood <subcommand>         Optional native Blood v0.0.23 engine (status|test|verify|discover|invert|say)
    status                   Show detected Blood toolchain and binary status
    test                     Run native Blood test + check suite (10 tests)
    verify [--mermaid]       Run exhaustive finite-state/Tarjan formal verifier (5 models) + mutation gates
    discover [--domain --rounds --islands --pop --seed --out]  Multi-island concurrent GBC v2 forge
    invert <wav> [--name id --out vessel.json]  Blind native 48 kHz WAV -> VesselOp inverse (Phi^-1)
    say [text] [--genome --offset-st --out --no-play --json]  Native zero-GC 48 kHz synthesis
  pack <target-dir>          Export a standalone zero-dependency pure-JS (+ optional Blood) repository`);
}

async function main() {
  const [, , cmd, ...rest] = process.argv;
  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") {
    printHelp();
    return;
  }

  const { positional, flags } = parseArgs(rest);

  if (cmd === "domains") {
    console.log(JSON.stringify(listDiscoveryDomains(), null, 2));
    return;
  }

  if (cmd === "run") {
    const target = positional[0];
    if (!target) throw new Error("run expects a .lawbook.json file path");
    const res = executeLawBookProgram(target, positional[1] || null);
    console.log(JSON.stringify(res, null, 2));
    return;
  }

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
    if (!target) throw new Error("inspect expects a JSON file path or GVOX genome");
    const maybeGvox = isGvoxSpell(target) || /\.gvox(\.txt)?$/i.test(target);
    let rawBuf = null;
    if (!maybeGvox && fs.existsSync(path.resolve(target))) {
      rawBuf = fs.readFileSync(path.resolve(target));
    }
    const rawHeadText = rawBuf ? rawBuf.subarray(0, 8).toString("utf8").trimStart() : "";
    if (maybeGvox || rawHeadText.startsWith("gvox1:") || rawHeadText.startsWith("GVOX")) {
      const input = isGvoxSpell(target) ? target : path.resolve(target);
      const dec = decodeGvox(input);
      console.log(JSON.stringify({
        schema: "genesis.gvox.v1",
        file: isGvoxSpell(target) ? "<inline-spell>" : target,
        name: dec.tensor.name,
        byteLength: dec.audit.byteLength,
        fitsSingleQr: dec.audit.fitsSingleQr,
        qrMaxBytes: dec.audit.qrMaxBytes,
        spellLength: dec.audit.spellLength,
        audit: dec.audit,
        vesselAudit: { ok: true, name: dec.vessel.name },
        voiceLawsAudit: dec.voiceLawsAudit,
      }, null, 2));
      if (!dec.audit.ok || !dec.voiceLawsAudit.ok) process.exitCode = 1;
      return;
    }
    const raw = rawBuf ? rawBuf.toString("utf8") : fs.readFileSync(path.resolve(target), "utf8");
    const doc = JSON.parse(raw);
    const isLawBook = doc.schema === "genesis.lawbook.v1";
    const isVessel = doc.schema === "genesis.vessel.v1";
    const isVesselFlow = doc.schema === "genesis.vessel_flow.v1";
    const isAlgebra = doc.schema === "genesis.operator_algebra.v1";
    const isVoiceLaws = doc.version === 1 && doc.hop_ms === 10 && doc.U && doc.A && doc.P;

    if (isVoiceLaws) {
      const audit = auditVoiceLaws(doc);
      console.log(JSON.stringify({
        schema: doc.meta?.schema ?? "genesis.voicelaws.v1",
        file: target,
        bytes: Buffer.byteLength(raw, "utf8"),
        audit,
        meta: doc.meta
          ? {
              ...doc.meta,
              adaptedCounts: doc.meta.adaptedCounts ? Object.keys(doc.meta.adaptedCounts).length : undefined,
              anchorVessel: doc.meta.anchorVessel ? doc.meta.anchorVessel.name : undefined,
            }
          : null,
        summary: {
          phones: Object.keys(doc.A.targets ?? {}).length,
          contextEffects: Object.keys(doc.A.effects ?? {}).length,
          stopLaws: Object.keys(doc.A.stops ?? {}).length,
          edges: Object.keys(doc.A.edges ?? {}).length,
          variants: Object.keys(doc.A.variants ?? {}).length,
          prosodyModes: Object.keys(doc.P.modes ?? {}),
          hasCouplingLink: Boolean(doc.P.link),
        },
      }, null, 2));
      if (!audit.ok) process.exitCode = 1;
      return;
    }
    if (!isLawBook && !isVessel && !isVesselFlow && !isAlgebra) {
      throw new Error(`Unknown schema '${doc.schema}'. Expected genesis.lawbook.v1, genesis.vessel.v1, genesis.vessel_flow.v1, genesis.operator_algebra.v1, genesis.voicelaws.v1, or genesis.gvox.v1.`);
    }
    const audit = isLawBook
      ? auditLawBook(doc)
      : isVessel
        ? auditVesselPrivacy(doc)
        : isVesselFlow
          ? auditVesselFlowPrivacy(doc)
          : auditOperatorAlgebra(doc);
    console.log(JSON.stringify({ schema: doc.schema, file: target, audit, doc }, null, 2));
    if (!audit.ok) process.exitCode = 1;
    return;
  }

  if (cmd === "genome") {
    const sub = positional[0];
    if (sub === "compile") {
      const voiceLaws = resolveQuickstartVoiceLaws(flags.voicelaws ? String(flags.voicelaws) : null);
      const vessel = flags.voice
        ? resolveQuickstartVessel(String(flags.voice))
        : (voiceLaws.meta?.anchorVessel ? resolveQuickstartVessel(voiceLaws.meta.anchorVessel) : resolveQuickstartVessel(DEFAULT_VESSEL_PATH));
      const encoded = encodeGvox(voiceLaws, vessel, { name: flags.name ? String(flags.name) : vessel.name });
      const outPath = path.resolve(String(flags.out ?? "out/voice.gvox.txt"));
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, encoded.spell + "\n", "utf8");
      let rawSaved = null;
      if (flags["raw-out"]) {
        rawSaved = path.resolve(String(flags["raw-out"]));
        fs.mkdirSync(path.dirname(rawSaved), { recursive: true });
        fs.writeFileSync(rawSaved, encoded.bytes);
      }
      console.log(JSON.stringify({
        ok: encoded.audit.ok,
        name: encoded.tensor.name,
        byteLength: encoded.audit.byteLength,
        fitsSingleQr: encoded.audit.fitsSingleQr,
        qrMaxBytes: encoded.audit.qrMaxBytes,
        spellLength: encoded.audit.spellLength,
        saved: outPath,
        rawSaved,
      }, null, 2));
      if (!encoded.audit.ok) process.exitCode = 1;
      return;
    }
    if (sub === "inspect") {
      const target = positional[1];
      if (!target) throw new Error("genome inspect expects a .gvox, .gvox.txt, or inline gvox1:... spell");
      const input = isGvoxSpell(target) ? target : path.resolve(target);
      const dec = decodeGvox(input);
      console.log(JSON.stringify({
        schema: "genesis.gvox.v1",
        name: dec.tensor.name,
        byteLength: dec.audit.byteLength,
        fitsSingleQr: dec.audit.fitsSingleQr,
        qrMaxBytes: dec.audit.qrMaxBytes,
        spellLength: dec.audit.spellLength,
        audit: dec.audit,
        voiceLawsAudit: dec.voiceLawsAudit,
      }, null, 2));
      if (!dec.audit.ok || !dec.voiceLawsAudit.ok) process.exitCode = 1;
      return;
    }
    if (sub === "breed") {
      const rawA = positional[1];
      const rawB = positional[2];
      if (!rawA || !rawB) throw new Error("genome breed expects <genomeA> <genomeB>");
      const inputA = isGvoxSpell(rawA) ? rawA : path.resolve(rawA);
      const inputB = isGvoxSpell(rawB) ? rawB : path.resolve(rawB);
      const child = breedGvox(inputA, inputB, {
        mix: flags.mix !== undefined ? Number(flags.mix) : 0.5,
        mutate: flags.mutate !== undefined ? Number(flags.mutate) : 0.0,
        seed: flags.seed !== undefined ? Number(flags.seed) : 108,
        name: String(flags.name ?? "bred_voice"),
      });
      const outPath = path.resolve(String(flags.out ?? "out/bred.gvox.txt"));
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, child.spell + "\n", "utf8");
      console.log(JSON.stringify({
        ok: child.audit.ok,
        name: child.tensor.name,
        byteLength: child.audit.byteLength,
        fitsSingleQr: child.audit.fitsSingleQr,
        qrMaxBytes: child.audit.qrMaxBytes,
        spellLength: child.audit.spellLength,
        saved: outPath,
      }, null, 2));
      if (!child.audit.ok) process.exitCode = 1;
      return;
    }
    throw new Error(`Unknown genome subcommand '${sub}'. Use compile, inspect, or breed.`);
  }

  if (cmd === "bytecode") {
    const sub = positional[0];
    if (sub !== "discover") {
      throw new Error(`Unknown bytecode subcommand '${sub}'. Use discover.`);
    }
    const domainName = String(flags.domain ?? "coupled_oscillator");
    const mode = String(flags.mode ?? "ear");
    const domainObj = createDiscoveryDomain(domainName, domainName === "vocal_operators" ? { mode } : {});
    const episodes = defaultEpisodesForDomain(domainName);
    const res = discoverBytecodeLaws(domainObj, episodes, {
      rounds: Math.max(1, Number(flags.rounds ?? 5)),
      islands: Math.max(1, Number(flags.islands ?? 3)),
      populationPerRound: Math.max(4, Number(flags.pop ?? 24)),
      seed: flags.seed !== undefined ? Number(flags.seed) : 108,
    });
    const outPath = path.resolve(String(flags.out ?? "out/gbc.lawbook.json"));
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(res.lawBook.toJSON(), null, 2) + "\n", "utf8");
    console.log(JSON.stringify({
      domain: res.lawBook.domain,
      saved: outPath,
      bytecodeBytes: res.totalBytecodeBytes,
      lawBookBytes: res.audit.byteLength,
      auditOk: res.audit.ok,
      rules: res.lawBook.rules.length,
      holdoutLoss: [res.baseline.holdoutLoss, res.final.holdoutLoss],
      trainFalsifiersOk: res.final.trainFalsifiers.ok,
      holdoutFalsifiersOk: res.final.holdoutFalsifiers.ok,
      disassembly: res.programs.map((p) => disassembleGbc(p)),
    }, null, 2));
    if (!res.audit.ok) process.exitCode = 1;
    return;
  }

  if (cmd === "blood") {
    const sub = positional[0] ?? "status";
    if (sub === "status") {
      console.log(JSON.stringify(getBloodStatus(), null, 2));
      return;
    }
    if (sub === "test") {
      console.log(JSON.stringify(runBloodTests(), null, 2));
      return;
    }
    if (sub === "verify") {
      const wantMermaid = Boolean(flags.mermaid);
      const out = verifyWithBlood({ mermaid: wantMermaid });
      console.log(wantMermaid ? out : JSON.stringify(out, null, 2));
      if (!wantMermaid && !out.ok) process.exitCode = 1;
      return;
    }
    if (sub === "discover") {
      const out = discoverWithBlood({
        domain: String(flags.domain ?? "coupled_oscillator"),
        rounds: Number(flags.rounds ?? 4),
        islands: Number(flags.islands ?? 4),
        pop: Number(flags.pop ?? 24),
        seed: Number(flags.seed ?? 108),
        outPath: flags.out ? String(flags.out) : null,
      });
      console.log(JSON.stringify(out, null, 2));
      return;
    }
    if (sub === "invert") {
      const wavPath = positional[1];
      if (!wavPath) throw new Error("blood invert expects a WAV file path");
      const out = invertWithBlood(wavPath, {
        name: String(flags.name ?? "blood_inverted"),
        outPath: flags.out ? String(flags.out) : null,
      });
      console.log(JSON.stringify(out, null, 2));
      if (!out.ok) process.exitCode = 1;
      return;
    }
    if (sub === "say") {
      const text = positional.length > 1 ? positional.slice(1).join(" ") : DEFAULT_SENTENCE;
      const outPath = path.resolve(String(flags.out ?? "out/bgenesis.wav"));
      const res = speakWithBlood(text, {
        genomePath: flags.genome ? String(flags.genome) : DEFAULT_GVOX_PRESET_PATH,
        offsetSt: Number(flags["offset-st"] ?? 0),
        outPath,
      });
      if (flags.json) {
        console.log(JSON.stringify(res.info, null, 2));
      } else {
        console.log(text);
        console.log(`保存: ${outPath} (${res.info.samples} samples, 48000 Hz, Blood bgenesis, genome=${res.info.genomeBytes} B)`);
        if (!flags["no-play"] && !tryPlay(outPath)) {
          console.log("再生できるプレイヤーが見つからないため、保存ファイルを開いて聴いてください。");
        }
        console.log(`\n${CREDIT}`);
      }
      return;
    }
    throw new Error(`Unknown blood subcommand '${sub}'. Use status, test, verify, discover, invert, or say.`);
  }

  if (cmd === "pack") {
    const target = positional[0];
    if (!target) throw new Error("pack expects a target directory path");
    const res = packStandaloneGenesis(path.resolve(target));
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === "discover") {
    const domain = String(flags.domain ?? "vocal_operators");
    const mode = String(flags.mode ?? "ear");
    const rounds = Math.max(1, Number(flags.rounds ?? 4));
    const res = await discoverQuickstartLaws({
      domain,
      mode,
      rounds,
      llmEndpoint: flags["llm-endpoint"] ? String(flags["llm-endpoint"]) : null,
      llmModel: flags["llm-model"] ? String(flags["llm-model"]) : "local-model",
    });
    const domainObj = createDiscoveryDomain(domain, domain === "vocal_operators" ? { mode } : {});
    let outLawBook = res.lawBook;
    let simplified = null;
    if (flags.simplify) {
      const simp = simplifyLawBook(domainObj, outLawBook);
      outLawBook = simp.lawBook;
      simplified = {
        mergedRules: simp.mergedRules,
        droppedRules: simp.droppedRules,
        maxEquivalenceError: simp.maxEquivalenceError,
      };
    }
    let algebra = null;
    let algebraSaved = null;
    if (flags["invent-algebra"]) {
      const inv = inventMacroOperators(domainObj, outLawBook);
      algebra = {
        operatorCount: inv.operators.length,
        auditOk: inv.audit.ok,
        operators: inv.operators.map((o) => ({
          id: o.id,
          templateExpr: o.templateExpr,
          occurrences: o.occurrences,
          mdlGain: o.mdlGain,
          totality: o.axioms.totality,
          parity: o.axioms.parity,
          dissipativity: o.axioms.dissipativity,
        })),
      };
      if (flags["out-algebra"]) {
        algebraSaved = path.resolve(String(flags["out-algebra"]));
        fs.mkdirSync(path.dirname(algebraSaved), { recursive: true });
        const { audit: _audit, ...doc } = inv;
        fs.writeFileSync(algebraSaved, JSON.stringify(doc, null, 2) + "\n", "utf8");
      }
    }
    const outAudit = auditLawBook(outLawBook.toJSON());
    const outPath = path.resolve(String(flags.out ?? "out/discovered.lawbook.json"));
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(outLawBook.toJSON(), null, 2) + "\n", "utf8");
    const summary = {
      domain: outLawBook.domain,
      mode: domain === "vocal_operators" ? mode : "default",
      saved: outPath,
      bytes: outAudit.byteLength,
      auditOk: outAudit.ok,
      rules: outLawBook.rules.length,
      trainLoss: [res.baseline.trainLoss, res.final.trainLoss],
      holdoutLoss: [res.baseline.holdoutLoss, res.final.holdoutLoss],
      trainFalsifiersOk: res.final.trainFalsifiers.ok,
      holdoutFalsifiersOk: res.final.holdoutFalsifiers.ok,
      simplified,
      algebra,
      algebraSaved,
      notes: res.notes,
    };
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  if (cmd === "fit") {
    if (!positional.length) throw new Error("fit expects one or more local WAV file or directory paths");
    const baseVesselPath = flags.base ? path.resolve(String(flags.base)) : null;
    let baseVoiceLawsPath = flags["base-voicelaws"] ? path.resolve(String(flags["base-voicelaws"])) : null;
    if (!baseVoiceLawsPath && baseVesselPath && /\.vessel\.json$/i.test(baseVesselPath)) {
      const sibling = baseVesselPath.replace(/\.vessel\.json$/i, ".voicelaws.json");
      if (fs.existsSync(sibling)) baseVoiceLawsPath = sibling;
    }

    const res = await fitLocalVoice(
      positional.map((p) => path.resolve(p)),
      {
        kana: flags.kana ? String(flags.kana) : null,
        baseVessel: baseVesselPath,
        baseVoiceLaws: baseVoiceLawsPath,
        blendWeight: flags.weight !== undefined ? Number(flags.weight) : null,
        name: String(flags.name ?? "custom_voice"),
        rounds: Math.max(0, Number(flags.rounds ?? 4)),
      },
    );
    const outVessel = path.resolve(String(flags["out-vessel"] ?? "out/custom.vessel.json"));
    const outLaws = path.resolve(String(flags["out-laws"] ?? "out/custom.lawbook.json"));
    const outVoiceLaws = path.resolve(String(flags["out-voicelaws"] ?? "out/custom.voicelaws.json"));
    fs.mkdirSync(path.dirname(outVessel), { recursive: true });
    fs.mkdirSync(path.dirname(outLaws), { recursive: true });
    fs.mkdirSync(path.dirname(outVoiceLaws), { recursive: true });
    fs.writeFileSync(outVessel, JSON.stringify(res.vessel.toJSON(), null, 2) + "\n", "utf8");
    fs.writeFileSync(outLaws, JSON.stringify(res.lawBook.toJSON(), null, 2) + "\n", "utf8");
    fs.writeFileSync(outVoiceLaws, JSON.stringify(res.voiceLaws) + "\n", "utf8");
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
      savedVoiceLaws: outVoiceLaws,
      voiceLawsBytes: res.voiceLawsAudit.byteLength,
      voiceLawsAuditOk: res.voiceLawsAudit.ok,
      alignment: res.alignmentSummary,
      lawSource: res.lawSource,
      ruleCount: res.lawBook.rules.length,
      next: `node genesis.mjs say --voice ${outVessel} --laws ${outLaws} --voicelaws ${outVoiceLaws}`,
    }, null, 2));
    return;
  }

  if (cmd === "say") {
    const text = positional.length ? positional.join(" ") : DEFAULT_SENTENCE;
    const renderer = String(flags.renderer ?? "fs01").toLowerCase();
    const res = speakGenesis(text, {
      voice: flags.voice ? String(flags.voice) : (flags.voicelaws ? undefined : DEFAULT_VESSEL_PATH),
      laws: flags.laws ? String(flags.laws) : DEFAULT_LAWBOOK_PATH,
      voiceLaws: flags.voicelaws ? String(flags.voicelaws) : null,
      flow: flags.flow ? String(flags.flow) : null,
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
        trainingSeconds: res.trainingSeconds,
        humanRecordingSeconds: res.humanRecordingSeconds,
        encodedBytes: res.encodedBytes,
        vessel: res.vessel.name,
        vesselBytes: res.vesselAudit.byteLength,
        flow: res.flow?.name ?? null,
        flowAuditOk: res.flowAudit ? res.flowAudit.ok : null,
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
      const flowPart = res.flow ? ` | 流: ${res.flow.name}` : "";
      console.log(`学習: ${res.trainingSeconds}s (人間録音 ${res.humanRecordingSeconds}s) | 器: ${res.vessel.name} (${res.vesselAudit.byteLength} B)${flowPart} | 規則: ${res.lawBook.rules.length} 本 (${res.lawBookAudit.byteLength} B) | MIMI SOLO: ${res.metrics.mimiSolo} | Link: ${res.metrics.crossBandLink.status} (${res.metrics.crossBandLink.diffCosine})`);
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
