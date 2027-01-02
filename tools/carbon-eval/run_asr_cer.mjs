#!/usr/bin/env node
/**
 * tools/carbon-eval/run_asr_cer.mjs — 1-command external ASR CER & MIMI manifest harness.
 *
 * Synthesizes a fixed 12-sentence Japanese corpus across Carbon engines (`aris`, `haruko`, `koe2`),
 * optionally ingests external WAV directories (`--compare-dir genesis=/path --compare-dir voicevox=/path`),
 * emits `mimi_manifest.jsonl` + `mimi_guides/*.json` compatible with `origin/mimi`'s `mimi_phones`,
 * and scores everything into one JSON report via `asr_cer_runner.py`.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  speakKanaViaAstraAris,
  synthHaruko,
  speakKanaViaKoe2PhaseGestures,
  encodeWav16Bit,
  decodeWav,
  evaluateMimiJidou,
} from "../../src/index.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CORPUS = path.join(SCRIPT_DIR, "corpus_ja.json");
const RUNNER_PY = path.join(SCRIPT_DIR, "asr_cer_runner.py");

const USAGE = [
  "Usage: node tools/carbon-eval/run_asr_cer.mjs [options]",
  "",
  "Options:",
  "  --engines <list>       Comma-separated Carbon engines: aris,haruko,koe2 (default: aris,haruko)",
  "  --compare-dir <n=dir>  External WAV dir containing <id>.wav (repeatable, e.g. genesis=/tmp/g)",
  "  --backend <name>       faster-whisper | kanaria | jidou | mock | none (default: mock)",
  "  --model <name_or_dir>  Model name or directory forwarded to asr_cer_runner.py",
  "  --corpus <path>        Override corpus JSON (default: tools/carbon-eval/corpus_ja.json)",
  "  --work-dir <dir>       Working directory for WAVs & MIMI manifest (default: temp dir)",
  "  --out <path>           Output CER JSON report path (required unless --backend none)",
  "  --keep-work            Keep temp work-dir when --work-dir is omitted",
].join("\n");

const KANA_PHONES = {
  "あ": ["a"], "い": ["i"], "う": ["u"], "え": ["e"], "お": ["o"],
  "か": ["k", "a"], "き": ["k", "i"], "く": ["k", "u"], "け": ["k", "e"], "こ": ["k", "o"],
  "が": ["g", "a"], "ぎ": ["g", "i"], "ぐ": ["g", "u"], "げ": ["g", "e"], "ご": ["g", "o"],
  "さ": ["s", "a"], "し": ["sh", "i"], "す": ["s", "u"], "せ": ["s", "e"], "そ": ["s", "o"],
  "ざ": ["z", "a"], "じ": ["j", "i"], "ず": ["z", "u"], "ぜ": ["z", "e"], "ぞ": ["z", "o"],
  "た": ["t", "a"], "ち": ["ch", "i"], "つ": ["ts", "u"], "て": ["t", "e"], "と": ["t", "o"],
  "だ": ["d", "a"], "ぢ": ["j", "i"], "づ": ["z", "u"], "で": ["d", "e"], "ど": ["d", "o"],
  "な": ["n", "a"], "に": ["n", "i"], "ぬ": ["n", "u"], "ね": ["n", "e"], "の": ["n", "o"],
  "は": ["h", "a"], "ひ": ["h", "i"], "ふ": ["f", "u"], "へ": ["h", "e"], "ほ": ["h", "o"],
  "ば": ["b", "a"], "び": ["b", "i"], "ぶ": ["b", "u"], "べ": ["b", "e"], "ぼ": ["b", "o"],
  "ぱ": ["p", "a"], "ぴ": ["p", "i"], "ぷ": ["p", "u"], "ぺ": ["p", "e"], "ぽ": ["p", "o"],
  "ま": ["m", "a"], "み": ["m", "i"], "む": ["m", "u"], "め": ["m", "e"], "も": ["m", "o"],
  "や": ["y", "a"], "ゆ": ["y", "u"], "よ": ["y", "o"],
  "ら": ["r", "a"], "り": ["r", "i"], "る": ["r", "u"], "れ": ["r", "e"], "ろ": ["r", "o"],
  "わ": ["w", "a"], "を": ["o"], "ん": ["N"], "っ": ["cl"],
  "きゃ": ["ky", "a"], "きゅ": ["ky", "u"], "きょ": ["ky", "o"],
  "ぎゃ": ["gy", "a"], "ぎゅ": ["gy", "u"], "ぎょ": ["gy", "o"],
  "しゃ": ["sh", "a"], "しゅ": ["sh", "u"], "しょ": ["sh", "o"],
  "じゃ": ["j", "a"], "じゅ": ["j", "u"], "じょ": ["j", "o"],
  "ちゃ": ["ch", "a"], "ちゅ": ["ch", "u"], "ちょ": ["ch", "o"],
  "にゃ": ["ny", "a"], "にゅ": ["ny", "u"], "にょ": ["ny", "o"],
  "ひゃ": ["hy", "a"], "ひゅ": ["hy", "u"], "ひょ": ["hy", "o"],
  "びゃ": ["by", "a"], "びゅ": ["by", "u"], "びょ": ["by", "o"],
  "ぴゃ": ["py", "a"], "ぴゅ": ["py", "u"], "ぴょ": ["py", "o"],
  "みゃ": ["my", "a"], "みゅ": ["my", "u"], "みょ": ["my", "o"],
  "りゃ": ["ry", "a"], "りゅ": ["ry", "u"], "りょ": ["ry", "o"],
};

function kanaToPhoneGuide(kana) {
  const phones = ["sil"];
  let i = 0;
  while (i < kana.length) {
    const ch = kana[i];
    if (" 、。，．！？!?「」『』・".includes(ch)) {
      if (phones[phones.length - 1] !== "pau" && phones[phones.length - 1] !== "sil") {
        phones.push("pau");
      }
      i++;
      continue;
    }
    const two = kana.slice(i, i + 2);
    if (KANA_PHONES[two]) {
      phones.push(...KANA_PHONES[two]);
      i += 2;
      continue;
    }
    if (ch === "ー" && phones.length > 1) {
      phones.push(phones[phones.length - 1]);
      i++;
      continue;
    }
    if (KANA_PHONES[ch]) {
      phones.push(...KANA_PHONES[ch]);
    }
    i++;
  }
  if (phones[phones.length - 1] === "pau") phones.pop();
  phones.push("sil");
  return phones;
}

function parseArgs(argv) {
  let engines = ["aris", "haruko"];
  const compareDirs = [];
  let backend = "mock";
  let model = null;
  let corpusPath = DEFAULT_CORPUS;
  let workDir = null;
  let outPath = null;
  let keepWork = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") {
      console.log(USAGE);
      process.exit(0);
    } else if (a === "--engines") {
      const raw = argv[++i] ?? "";
      engines = raw.split(",").map((s) => s.trim()).filter(Boolean);
    } else if (a === "--compare-dir") {
      const raw = argv[++i] ?? "";
      const eq = raw.indexOf("=");
      if (eq <= 0) throw new Error(`--compare-dir expects name=path, got: ${raw}`);
      compareDirs.push({ name: raw.slice(0, eq).trim(), dir: path.resolve(raw.slice(eq + 1)) });
    } else if (a === "--backend") {
      backend = argv[++i];
    } else if (a === "--model") {
      model = argv[++i];
    } else if (a === "--corpus") {
      corpusPath = path.resolve(argv[++i]);
    } else if (a === "--work-dir") {
      workDir = path.resolve(argv[++i]);
    } else if (a === "--out") {
      outPath = path.resolve(argv[++i]);
    } else if (a === "--keep-work") {
      keepWork = true;
    } else {
      throw new Error(`Unknown option: ${a}\n\n${USAGE}`);
    }
  }

  if (!["faster-whisper", "kanaria", "jidou", "mock", "none"].includes(backend)) {
    throw new Error(`Invalid --backend: ${backend}`);
  }
  if (backend !== "none" && !outPath) {
    throw new Error("Missing required --out <report.json> (or pass --backend none)");
  }
  return { engines, compareDirs, backend, model, corpusPath, workDir, outPath, keepWork };
}

function synthCarbon(engine, kana, seed = 2026) {
  if (engine === "aris") return speakKanaViaAstraAris(kana, { cast: "nukumi", tempo: 1.0 });
  if (engine === "haruko") return synthHaruko(kana, { preset: "haruko", seed });
  if (engine === "koe2") return speakKanaViaKoe2PhaseGestures(kana, { sr: 24000, engine: "aris" });
  throw new Error(`Unknown Carbon engine: ${engine} (expected aris|haruko|koe2)`);
}

const opts = parseArgs(process.argv.slice(2));
const corpus = JSON.parse(fs.readFileSync(opts.corpusPath, "utf8"));
const createdTemp = !opts.workDir;
const workDir = opts.workDir || fs.mkdtempSync(path.join(os.tmpdir(), "ttslabo-carbon-eval-"));
const guidesDir = path.join(workDir, "mimi_guides");
fs.mkdirSync(guidesDir, { recursive: true });

try {
  const manifest = [];
  const mimiLines = [];

  for (const eng of opts.engines) {
    const sysName = `carbon-${eng}`;
    const wavDir = path.join(workDir, "wav", sysName);
    fs.mkdirSync(wavDir, { recursive: true });
    for (const item of corpus) {
      const r = synthCarbon(eng, item.kana);
      const wavPath = path.join(wavDir, `${item.id}.wav`);
      fs.writeFileSync(wavPath, encodeWav16Bit(r.samples, r.sr));
      manifest.push({ system: sysName, id: item.id, category: item.category, text: item.text, kana: item.kana, wav: wavPath });
      const guide = { phones: kanaToPhoneGuide(item.kana) };
      fs.writeFileSync(path.join(guidesDir, `${sysName}_${item.id}.json`), JSON.stringify(guide, null, 2));
      mimiLines.push(JSON.stringify({
        recording_id: `${sysName}_${item.id}`,
        speaker_id: sysName,
        sentence_id: item.id,
        source_recording_id: `${sysName}_${item.id}`,
        wav_path: wavPath,
        label_source: "transcript_only",
        text: item.text,
        kana: item.kana,
        phones: [],
      }));
    }
  }

  for (const cmp of opts.compareDirs) {
    for (const item of corpus) {
      const wavPath = path.join(cmp.dir, `${item.id}.wav`);
      if (!fs.existsSync(wavPath)) {
        throw new Error(`Missing WAV for --compare-dir ${cmp.name}: ${wavPath}`);
      }
      manifest.push({ system: cmp.name, id: item.id, category: item.category, text: item.text, kana: item.kana, wav: wavPath });
      const guide = { phones: kanaToPhoneGuide(item.kana) };
      fs.writeFileSync(path.join(guidesDir, `${cmp.name}_${item.id}.json`), JSON.stringify(guide, null, 2));
      mimiLines.push(JSON.stringify({
        recording_id: `${cmp.name}_${item.id}`,
        speaker_id: cmp.name,
        sentence_id: item.id,
        source_recording_id: `${cmp.name}_${item.id}`,
        wav_path: wavPath,
        label_source: "transcript_only",
        text: item.text,
        kana: item.kana,
        phones: [],
      }));
    }
  }

  if (opts.backend === "jidou") {
    for (const entry of manifest) {
      const dec = decodeWav(fs.readFileSync(entry.wav));
      const guidePhones = kanaToPhoneGuide(entry.kana);
      const ev = evaluateMimiJidou(dec.samples, dec.sampleRate);
      const al = evaluateMimiJidou(dec.samples, dec.sampleRate, { guidePhones, closedLoop: false });
      entry.hyp = ev.kana;
      entry.jidou = {
        hasSpeech: ev.hasSpeech,
        pUtt: ev.pUtt,
        lambda0: ev.vessel.lambda0,
        alphaOq: ev.vessel.alphaOq,
        medianF0Hz: ev.medianF0Hz,
        closedLoopErbMaeDb: ev.closedLoopErbMaeDb,
        packetBytes: ev.packetBytes,
        freePhones: ev.phones,
        alignedSegments: al.segments.length,
      };
    }
  }

  const manifestPath = path.join(workDir, "asr_manifest.json");
  const mimiManifestPath = path.join(workDir, "mimi_manifest.jsonl");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  fs.writeFileSync(mimiManifestPath, mimiLines.join("\n") + "\n", "utf8");

  console.log(`[carbon-eval] prepared ${manifest.length} WAV entry(s) -> ${workDir}`);
  console.log(`[carbon-eval] MIMI manifest -> ${mimiManifestPath} (guides -> ${guidesDir})`);

  if (opts.backend !== "none") {
    const pyArgs = ["-B", RUNNER_PY, "--manifest", manifestPath, "--backend", opts.backend, "--out", opts.outPath];
    if (opts.model) pyArgs.push("--model", opts.model);
    execFileSync("python3", pyArgs, { stdio: "inherit" });
  }
} finally {
  if (createdTemp && !opts.keepWork && opts.backend !== "none") {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}
