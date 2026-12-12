#!/usr/bin/env node
/**
 * cli.mjs — TTS研究所 (tts-lab v0.3.0-carbon) Zero-Dependency Node.js CLI
 *
 * Supports:
 *   - Multi-engine synthesis (-e haruko|koharu|chimera|astra|hikkoshi|kusanagi|bioref)
 *   - Zero-FFT 1D Air-Caress vs Electric-Slap inspection (--caress <audio.wav>)
 *   - 10-Axis + 31-Mirror single WAV inspection (--inspect <audio.wav>)
 *   - 3-Tier Log-Lag (0.25-760ms) Zero-FFT PNG rendering (--lag-png <in.wav> -o <out.png>)
 *   - Differential Mirror Discrimination & Concatenation Audit (--audit [--ideal-dir DIR] [--cand-dir DIR] [--markdown])
 */
import fs from "node:fs";
import path from "node:path";
import {
  synthHaruko,
  synthChimera01,
  synthKuda,
  synthHikkoshi,
  synthKusanagi,
  synthBioReference,
  measureAirCaress1D,
  KUSANAGI_PRESETS,
  KUSANAGI_SR,
  evaluate10Axes,
  formatLabReport,
  analyzeLagRgb,
  DEFAULT_PROTOCOL,
  evaluateMirror16,
  auditDiscrimination,
  formatDiscriminationMarkdown,
  encodeWav,
  decodeWav,
  concatSamplesWithPause,
} from "./src/index.mjs";
import { renderLagPng } from "./src/render_lag_png.mjs";

const BENCH_PHRASE = "わたし、にほんご、ちょっとしゃべれます。きょうも、きっと、うまくいくよ";

export function runEngine(engine, text, opts = {}) {
  const seed = opts.seed ?? 2026;
  if (engine === "haruko" || engine === "koharu") {
    return synthHaruko(text, {
      preset: engine,
      seed,
      ...(opts.f0 !== undefined ? { baseF0: opts.f0 } : {}),
      ...(opts.silkHz !== undefined ? { silkFreq: opts.silkHz } : {}),
      ...(opts.tilt !== undefined ? { tiltDbPerOct: opts.tilt } : {}),
      ...(opts.tempo !== undefined ? { tempoRate: opts.tempo } : {}),
    });
  }
  if (engine === "chimera") {
    return synthChimera01(text, { seed, eps: opts.eps, coStiff: opts.co, inertiaMs: opts.inertia, lungRateScale: opts.lung });
  }
  if (engine === "astra") {
    return synthKuda(text, { preset: "astra", srOut: 44100, seed });
  }
  if (engine === "hikkoshi") {
    const r = synthHikkoshi(text, { preset: "kawaii", seed });
    return { samples: r.samples, sr: r.sampleRate, wav: encodeWav(r.samples, r.sampleRate) };
  }
  if (engine === "kusanagi") {
    const r = synthKusanagi(text, { ...KUSANAGI_PRESETS.toiki, seed });
    const samples = r.samples || r;
    return { samples, sr: KUSANAGI_SR, wav: encodeWav(samples, KUSANAGI_SR) };
  }
  if (engine === "bioref") {
    const r = synthBioReference(text, { preset: "female_ideal", sr: 48000, seed });
    return { samples: r.samples, sr: r.sr, wav: encodeWav(r.samples, r.sr) };
  }
  throw new Error(`Unknown engine: ${engine} (expected haruko|koharu|chimera|astra|hikkoshi|kusanagi|bioref)`);
}

function loadWavDir(dirPath, group) {
  const abs = path.resolve(dirPath);
  const files = fs.readdirSync(abs).filter((f) => /\.wav$/i.test(f)).sort();
  return files.map((fn) => {
    const dec = decodeWav(fs.readFileSync(path.join(abs, fn)));
    const base = fn.replace(/\.wav$/i, "");
    let sentenceKey = null;
    if (/(?:^|[_-])l1$/i.test(base)) sentenceKey = "L1";
    else if (/(?:^|[_-])l2$/i.test(base)) sentenceKey = "L2";
    else if (/(?:^|[_-])(concat|l1_l2)$/i.test(base)) sentenceKey = "CONCAT";
    const voice = sentenceKey ? base.replace(/[_-](l1|l2|concat|l1_l2)$/i, "") : base;
    return {
      id: `${group}_${base}`,
      label: fn,
      voice,
      group,
      sentenceKey,
      samples: dec.samples,
      sr: dec.sampleRate,
      mirror: evaluateMirror16(dec.samples, dec.sampleRate),
    };
  });
}

const argv = process.argv.slice(2);
let engine = "haruko";
let outPath = null;
let inspectWav = null;
let caressWav = null;
let lagPngIn = null;
let runBench = false;
let runAudit = false;
let mdOut = false;
let jsonOut = false;
let seed = 2026;
let eps, co, inertia, lung, f0, silkHz, tilt, tempo;
const idealDirs = [];
const candDirs = [];
const texts = [];

for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--bench") runBench = true;
  else if (a === "--audit") runAudit = true;
  else if (a === "--markdown" || a === "--md") mdOut = true;
  else if (a === "--json" || (a === "--format" && argv[i + 1] === "json")) {
    if (a === "--format") i++;
    jsonOut = true;
  } else if (a === "-e" || a === "--engine") engine = argv[++i];
  else if (a === "-o" || a === "--out") outPath = argv[++i];
  else if (a === "--inspect") inspectWav = argv[++i];
  else if (a === "--caress") caressWav = argv[++i];
  else if (a === "--lag-png") lagPngIn = argv[++i];
  else if (a === "--ideal-dir") idealDirs.push(argv[++i]);
  else if (a === "--cand-dir") candDirs.push(argv[++i]);
  else if (a === "--seed") seed = Number(argv[++i]);
  else if (a === "--f0") f0 = Number(argv[++i]);
  else if (a === "--silk-hz") silkHz = Number(argv[++i]);
  else if (a === "--tilt") tilt = Number(argv[++i]);
  else if (a === "--tempo") tempo = Number(argv[++i]);
  else if (a === "--eps") eps = Number(argv[++i]);
  else if (a === "--co") co = Number(argv[++i]);
  else if (a === "--inertia") inertia = Number(argv[++i]);
  else if (a === "--lung") lung = Number(argv[++i]);
  else if (a === "-h" || a === "--help") {
    console.log([
      "Usage:",
      "  node cli.mjs [options] \"<日本語テキスト>\"",
      "  node cli.mjs --caress <audio.wav> [--json]",
      "  node cli.mjs --audit [--ideal-dir <local_wav_dir>] [--cand-dir <dir>] [--markdown|--json]",
      "  node cli.mjs --lag-png <input.wav> -o <lag_skeleton.png>",
      "  node cli.mjs --inspect <audio.wav> [--json]",
      "  node cli.mjs --bench [--json]",
      "",
      "Options:",
      "  -e, --engine <haruko|koharu|chimera|astra|hikkoshi|kusanagi|bioref>  Engine to synthesize (default: haruko)",
      "  -o, --out <file>                                                     Output WAV or PNG file path",
      "  --caress <in.wav>                                                    Measure Zero-FFT 1D Air-Caress kinematics",
      "  --f0 <Hz>                                                            Haruko/Koharu base F0 in Hz (default: 300 / 286.5)",
      "  --silk-hz <Hz>                                                       LR8 Crystal-to-Silk crossover frequency",
      "  --tilt <dB/oct>                                                      Spectral tilt in dB/oct (e.g. -6.0 or -10.0)",
      "  --tempo <rate>                                                       Speaking tempo multiplier (default: 1.0)",
      "  --ideal-dir <dir>                                                    Local unbundled ideal WAV folder",
      "  --cand-dir <dir>                                                     Local candidate WAV folder",
      "  --markdown                                                           Format discrimination audit as Markdown tables",
      "  --json                                                               Output machine/LLM-friendly JSON",
    ].join("\n"));
    process.exit(0);
  } else if (!a.startsWith("-")) {
    texts.push(a);
  } else {
    console.error(`Unknown option: ${a}`);
    process.exit(1);
  }
}

if (caressWav) {
  const dec = decodeWav(fs.readFileSync(caressWav));
  const res = measureAirCaress1D(dec.samples, dec.sampleRate);
  if (jsonOut) {
    console.log(JSON.stringify({ file: caressWav, ...res }, null, 2));
  } else {
    console.log(`[Air-Caress 1D] ${path.basename(caressWav)} -> Caress=${res.caressScorePct}% | jerk/vel=${res.jerkToVelRatio} | accel/vel=${res.accelToVelRatio} | cochlearCrest=${res.cochlearClickCrest} | pauseFloor=${res.pauseFloorRelDb}dB`);
  }
  process.exit(0);
}

if (lagPngIn) {
  const dec = decodeWav(fs.readFileSync(lagPngIn));
  const analysis = analyzeLagRgb(dec.samples, dec.sampleRate, { minTauMs: 0.25, maxTauMs: 760 });
  const png = renderLagPng(analysis, { width: 920, height: 480, scale: "log" });
  const dst = outPath || lagPngIn.replace(/\.wav$/i, "") + "_lag_rgb.png";
  fs.mkdirSync(path.dirname(path.resolve(dst)), { recursive: true });
  fs.writeFileSync(dst, png);
  console.log(`Saved 3-Tier Log-Lag RGB PNG -> ${dst} (F0=${analysis.summary.medianF0Hz}Hz, cavity=${analysis.summary.cavityMedianMs}ms)`);
  process.exit(0);
}

if (inspectWav) {
  const dec = decodeWav(fs.readFileSync(inspectWav));
  const m16 = evaluateMirror16(dec.samples, dec.sampleRate);
  const caress = measureAirCaress1D(dec.samples, dec.sampleRate);
  if (jsonOut) {
    const { lag, ...rest } = m16;
    console.log(JSON.stringify({ file: inspectWav, lagSummary: lag.summary, airCaress: caress, ...rest }, null, 2));
  } else {
    console.log(formatLabReport(path.basename(inspectWav), m16.axes10));
    console.log(`  Verdict: ${m16.verdict} | Caress=${caress.caressScorePct}% (jerk=${caress.jerkToVelRatio}) | cavityTau=${m16.lag.summary.cavityMedianMs}ms | localTail=${m16.invariants.localTailMs}ms`);
    const hits = m16.mirrors.filter((x) => x.triggered).map((x) => `${x.id}(${x.score})`);
    console.log(`  Mirrors (31 axes): ${hits.length ? hits.join(", ") : "ALL 31 CLEAR"}`);
  }
  process.exit(0);
}

if (runAudit) {
  const idealClips = idealDirs.length
    ? idealDirs.flatMap((d) => loadWavDir(d, "ideal"))
    : (() => {
        const s1 = runEngine("bioref", DEFAULT_PROTOCOL.L1, { seed });
        const s2 = runEngine("bioref", DEFAULT_PROTOCOL.L2, { seed });
        const sc = concatSamplesWithPause(s1.samples, s2.samples, s1.sr, DEFAULT_PROTOCOL.pauseSec);
        return [
          { id: "ideal_bioref_L1", voice: "BioRef-Female", group: "ideal", sentenceKey: "L1", samples: s1.samples, sr: s1.sr, mirror: evaluateMirror16(s1.samples, s1.sr) },
          { id: "ideal_bioref_L2", voice: "BioRef-Female", group: "ideal", sentenceKey: "L2", samples: s2.samples, sr: s2.sr, mirror: evaluateMirror16(s2.samples, s2.sr) },
          { id: "ideal_bioref_CONCAT", voice: "BioRef-Female", group: "ideal", sentenceKey: "CONCAT", samples: sc, sr: s1.sr, mirror: evaluateMirror16(sc, s1.sr) },
        ];
      })();

  const candClips = candDirs.length
    ? candDirs.flatMap((d) => loadWavDir(d, "candidate"))
    : ["haruko", "koharu", "chimera", "astra", "hikkoshi", "kusanagi"].flatMap((eng) => {
        const s1 = runEngine(eng, DEFAULT_PROTOCOL.L1, { seed });
        const s2 = runEngine(eng, DEFAULT_PROTOCOL.L2, { seed });
        const sc = concatSamplesWithPause(s1.samples, s2.samples, s1.sr, DEFAULT_PROTOCOL.pauseSec);
        return [
          { id: `cand_${eng}_L1`, voice: eng, group: "candidate", sentenceKey: "L1", samples: s1.samples, sr: s1.sr, mirror: evaluateMirror16(s1.samples, s1.sr) },
          { id: `cand_${eng}_L2`, voice: eng, group: "candidate", sentenceKey: "L2", samples: s2.samples, sr: s2.sr, mirror: evaluateMirror16(s2.samples, s2.sr) },
          { id: `cand_${eng}_CONCAT`, voice: eng, group: "candidate", sentenceKey: "CONCAT", samples: sc, sr: s1.sr, mirror: evaluateMirror16(sc, s1.sr) },
        ];
      });

  const audit = auditDiscrimination(idealClips, candClips);
  if (jsonOut) console.log(JSON.stringify(audit, null, 2));
  else console.log(formatDiscriminationMarkdown(audit));
  process.exit(0);
}

if (runBench) {
  const phrase = texts.join(" ").trim() || BENCH_PHRASE;
  const engines = ["haruko", "koharu", "chimera", "astra", "hikkoshi", "kusanagi"];
  const results = {};
  for (const eng of engines) {
    const r = runEngine(eng, phrase, { seed });
    const rep = evaluate10Axes(r.samples, r.sr);
    const caress = measureAirCaress1D(r.samples, r.sr);
    results[eng] = { ...rep, airCaress: caress };
    if (!jsonOut) console.log(formatLabReport(eng, rep) + `\n  Caress : score=${caress.caressScorePct}% jerk=${caress.jerkToVelRatio} buzz=${caress.cochlearClickCrest} floor=${caress.pauseFloorRelDb}dB`);
  }
  if (jsonOut) console.log(JSON.stringify({ phrase, seed, results }, null, 2));
  process.exit(0);
}

const phrase = texts.join(" ").trim() || BENCH_PHRASE;
const res = runEngine(engine, phrase, { seed, eps, co, inertia, lung, f0, silkHz, tilt, tempo });
const rep = evaluate10Axes(res.samples, res.sr);
const caress = measureAirCaress1D(res.samples, res.sr);
if (outPath) {
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, res.wav);
}
if (jsonOut) {
  console.log(JSON.stringify({ engine, phrase, outPath, airCaress: caress, ...rep }, null, 2));
} else {
  console.log(formatLabReport(engine, rep));
  console.log(`  Caress : score=${caress.caressScorePct}% jerk=${caress.jerkToVelRatio} buzz=${caress.cochlearClickCrest} floor=${caress.pauseFloorRelDb}dB`);
  if (outPath) console.log(`Saved WAV -> ${outPath}`);
}
