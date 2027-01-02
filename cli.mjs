#!/usr/bin/env node
/**
 * cli.mjs — TTS研究所 (tts-lab v0.4.1-carbon) Zero-Dependency Node.js CLI
 *
 * Supports:
 *   - Multi-engine synthesis (-e haruko|koharu|sayo|tsuya_*|solo02|chimera|astra|hikkoshi|kusanagi|bioref)
 *   - Multi-axis living vowel control (--vowel-richness <0..1.4>, default 1.0; 0.0 = v1.2 4-axis baseline)
 *   - Pure-JS Flight 28-Band Voiced Spectral SVD & weight(h) 2-Dir Audit (--flight <audio.wav> | --flight-corpus)
 *   - Pure-JS Link 01 3 kHz Cross-Band Envelope Coherence (--link <audio.wav>)
 *   - Zero-FFT 1D Air-Caress vs Electric-Slap inspection (--caress <audio.wav>)
 *   - Pure-JS MIMI 0.1 Short High-Frequency (>3 kHz, 5ms) Transient Glitch Audit (--mimi <audio.wav> [--ref <ref.wav>])
 *   - 10-Axis + 31-Mirror single WAV inspection (--inspect <audio.wav>)
 *   - 3-Tier Log-Lag (0.25-760ms) Zero-FFT PNG rendering (--lag-png <in.wav> -o <out.png>)
 *   - Differential Mirror Discrimination & Concatenation Audit (--audit [--ideal-dir DIR] [--cand-dir DIR] [--markdown])
 */
import fs from "node:fs";
import path from "node:path";
import {
  synthHaruko,
  synthAkina,
  AKINA_PRESETS,
  evaluateAkinaHusky,
  formatAkinaAuditMarkdown,
  synthKarui,
  synthGrok,
  resolveGrokEngine,
  synthChimera01,
  synthKuda,
  synthHikkoshi,
  synthKusanagi,
  synthBioReference,
  measureAirCaress1D,
  evaluateMimi01,
  measureCrossBandLink1D,
  measureVowelSobriety,
  measureFlightVowelSvd,
  evaluateFlight8Corpus,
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
  runKoe3CommonBenchmark,
  formatKoe3CommonScorecardMarkdown,
  evaluateUnifiedGate,
  formatUnifiedGateReport,
  evaluateMimiJidou,
  runMimiJidouBenchmark,
  formatMimiJidouBenchmarkMarkdown,
  auditJidouBlindSpots,
  formatJidouBlindSpotOracleMarkdown,
  speakKanaViaAstraAris,
} from "./src/index.mjs";
import { renderLagPng } from "./src/render_lag_png.mjs";

const BENCH_PHRASE = "わたし、にほんご、ちょっとしゃべれます。きょうも、きっと、うまくいくよ";

export function runEngine(engine, text, opts = {}) {
  const seed = opts.seed ?? 2026;
  // Haruko family and Astra Solo 02 share synthGrok. `astra` stays the KUDA preset below.
  if (resolveGrokEngine(engine)) {
    return synthGrok(text, { ...opts, engine });
  }
  if (Object.prototype.hasOwnProperty.call(AKINA_PRESETS, engine)) {
    return synthAkina(text, {
      preset: engine,
      seed,
      ...(opts.f0 !== undefined ? { baseF0: opts.f0 } : {}),
      ...(opts.silkHz !== undefined ? { silkFreq: opts.silkHz } : {}),
      ...(opts.tilt !== undefined ? { tiltDbPerOct: opts.tilt } : {}),
      ...(opts.tempo !== undefined ? { tempoRate: opts.tempo } : {}),
      ...(opts.async !== undefined ? { articulatorAsync: opts.async } : {}),
      ...(opts.openA !== undefined ? { openABloom: opts.openA } : {}),
      ...(opts.consClarity !== undefined ? { consonantClarity: opts.consClarity } : {}),
      ...(opts.vowelRichness !== undefined ? { vowelRichness: opts.vowelRichness } : {}),
      ...(opts.huskyBreath !== undefined ? { huskyBreath: opts.huskyBreath } : {}),
      ...((opts.chirimenCents ?? opts.chirimenDepthCents) !== undefined ? { chirimenDepthCents: opts.chirimenCents ?? opts.chirimenDepthCents } : {}),
      ...(opts.jawClose !== undefined ? { jawClose: opts.jawClose } : {}),
      ...(opts.nasalVeil !== undefined ? { sweetNasalVeil: opts.nasalVeil } : {}),
      ...(opts.tsuyaGloss !== undefined ? { tsuyaGloss: opts.tsuyaGloss } : {}),
      ...(opts.tailBreathMs !== undefined ? { tailBreathMs: opts.tailBreathMs } : {}),
      ...(opts.swing !== undefined ? { whisperToEdgeSwing: opts.swing } : {}),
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
  if (engine === "karui" || engine === "sotto" || engine === "kibi" || engine === "tsuya") {
    return synthKarui(text, {
      preset: engine,
      seed,
      ...(opts.f0 !== undefined ? { baseF0: opts.f0 } : {}),
      ...(opts.tempo !== undefined ? { tempo: opts.tempo } : {}),
    });
  }
  if (engine === "bioref") {
    const r = synthBioReference(text, { preset: "female_ideal", sr: 48000, seed });
    return { samples: r.samples, sr: r.sr, wav: encodeWav(r.samples, r.sr) };
  }
  throw new Error(`Unknown engine: ${engine} (expected haruko|koharu|solo02|karui|sotto|kibi|tsuya|akina|akina_talk|akina_tsuya|akina_desire|akina_velvet|akina_whisper|chimera|astra|hikkoshi|kusanagi|bioref)`);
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
let akinaAuditWav = null;
let akinaWhisperMode = false;
let caressWav = null;
let mimiWav = null;
let linkWav = null;
let flightWav = null;
let sobrietyWav = null;
let runFlightCorpus = false;
let refWav = null;
let lagPngIn = null;
let runBench = false;
let runKoe3Bench = false;
let runJidouBench = false;
let jidouWav = null;
let jidouGuide = null;
let parrotOutWav = null;
let jidouOracleWav = null;
let runJidouCorpusOracle = false;
let koe3BenchWav = null;
let koe3BenchFast = false;
let runAudit = false;
let runGate = false;
let gateWav = null;
let mdOut = false;
let jsonOut = false;
let seed = 2026;
let eps, co, inertia, lung, f0, silkHz, tilt, tempo, asyncAmt, openA, consClarity, vowelRichness, huskyBreath, chirimenCents, swing, jawClose, nasalVeil, tsuyaGloss, tailBreathMs;
const idealDirs = [];
const candDirs = [];
const texts = [];

for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--bench") runBench = true;
  else if (a === "--koe3-bench") runKoe3Bench = true;
  else if (a === "--jidou-bench") runJidouBench = true;
  else if (a === "--jidou") jidouWav = argv[++i];
  else if (a === "--jidou-guide") jidouGuide = argv[++i];
  else if (a === "--parrot-out") parrotOutWav = argv[++i];
  else if (a === "--jidou-oracle") jidouOracleWav = argv[++i];
  else if (a === "--jidou-corpus-oracle") runJidouCorpusOracle = true;
  else if (a === "--koe3-wav") koe3BenchWav = argv[++i];
  else if (a === "--koe3-fast") koe3BenchFast = true;
  else if (a === "--audit") runAudit = true;
  else if (a === "--gate") {
    runGate = true;
    if (argv[i + 1] && !argv[i + 1].startsWith("-") && /\.wav$/i.test(argv[i + 1])) {
      gateWav = argv[++i];
    }
  }
  else if (a === "--flight-corpus") runFlightCorpus = true;
  else if (a === "--markdown" || a === "--md") mdOut = true;
  else if (a === "--json" || (a === "--format" && argv[i + 1] === "json")) {
    if (a === "--format") i++;
    jsonOut = true;
  } else if (a === "-e" || a === "--engine") engine = argv[++i];
  else if (a === "-o" || a === "--out") outPath = argv[++i];
  else if (a === "--inspect") inspectWav = argv[++i];
  else if (a === "--akina-audit") akinaAuditWav = argv[++i];
  else if (a === "--whisper-mode") akinaWhisperMode = true;
  else if (a === "--caress") caressWav = argv[++i];
  else if (a === "--mimi") mimiWav = argv[++i];
  else if (a === "--link") linkWav = argv[++i];
  else if (a === "--flight") flightWav = argv[++i];
  else if (a === "--sobriety") sobrietyWav = argv[++i];
  else if (a === "--ref") refWav = argv[++i];
  else if (a === "--lag-png") lagPngIn = argv[++i];
  else if (a === "--ideal-dir") idealDirs.push(argv[++i]);
  else if (a === "--cand-dir") candDirs.push(argv[++i]);
  else if (a === "--seed") seed = Number(argv[++i]);
  else if (a === "--f0") f0 = Number(argv[++i]);
  else if (a === "--silk-hz") silkHz = Number(argv[++i]);
  else if (a === "--tilt") tilt = Number(argv[++i]);
  else if (a === "--tempo") tempo = Number(argv[++i]);
  else if (a === "--async") asyncAmt = Number(argv[++i]);
  else if (a === "--open-a") openA = Number(argv[++i]);
  else if (a === "--cons-clarity") consClarity = Number(argv[++i]);
  else if (a === "--vowel-richness") vowelRichness = Number(argv[++i]);
  else if (a === "--husky-breath") huskyBreath = Number(argv[++i]);
  else if (a === "--chirimen-cents") chirimenCents = Number(argv[++i]);
  else if (a === "--swing") swing = Number(argv[++i]);
  else if (a === "--jaw-close") jawClose = Number(argv[++i]);
  else if (a === "--nasal-veil") nasalVeil = Number(argv[++i]);
  else if (a === "--tsuya-gloss") tsuyaGloss = Number(argv[++i]);
  else if (a === "--tail-breath-ms") tailBreathMs = Number(argv[++i]);
  else if (a === "--eps") eps = Number(argv[++i]);
  else if (a === "--co") co = Number(argv[++i]);
  else if (a === "--inertia") inertia = Number(argv[++i]);
  else if (a === "--lung") lung = Number(argv[++i]);
  else if (a === "-h" || a === "--help") {
    console.log([
      "Usage:",
      "  node cli.mjs [options] \"<日本語テキスト>\"",
      "  node cli.mjs -e akina \"恋なんて、もう、知らないわー。\" -o akina.wav",
      "  node cli.mjs --akina-audit <audio.wav> [--whisper-mode] [--markdown|--json]",
      "  node cli.mjs --gate <audio.wav> [--json]",
      "  node cli.mjs --gate -e <engine> [\"<テキスト>\"] [--json]",
      "  node cli.mjs --flight <audio.wav> [--json]",
      "  node cli.mjs --flight-corpus [-e haruko] [--vowel-richness 1.0] [--json]",
      "  node cli.mjs --caress <audio.wav> [--json]",
      "  node cli.mjs --mimi <audio.wav> [--ref <ref.wav>] [--json]",
      "  node cli.mjs --link <audio.wav> [--json]",
      "  node cli.mjs --audit [--ideal-dir <local_wav_dir>] [--cand-dir <dir>] [--markdown|--json]",
      "  node cli.mjs --lag-png <input.wav> -o <lag_skeleton.png>",
      "  node cli.mjs --inspect <audio.wav> [--json]",
      "  node cli.mjs --bench [--json]",
      "  node cli.mjs --koe3-bench [--koe3-wav <sample_all_talk.wav>] [--koe3-fast] [--markdown|--json]",
      "  node cli.mjs --jidou <audio.wav> [--jidou-guide sil,s,a,cl,k,i,sil] [--parrot-out <parrot.wav>] [--json]",
      "  node cli.mjs --jidou-bench [--markdown|--json]",
      "  node cli.mjs --jidou-oracle <audio.wav> [--jidou-guide ...] [--json]",
      "  node cli.mjs --jidou-corpus-oracle [--json]",
      "",
      "Options:",
      "  -e, --engine <haruko|koharu|sayo|tsuya_neon|tsuya_deep|tsuya_fresh|solo02|karui|chimera|astra|hikkoshi|kusanagi|bioref>  Engine (default: haruko). solo02 is Astra Solo 02 wasm. astra is the JS KUDA preset. node grok.mjs speaks the same Haruko and Solo 02 paths.",
      "  -o, --out <file>                                                     Output WAV or PNG file path",
      "  --gate [in.wav]                                                      Run strict Unified Quality Gate (all 8 checks, exit 1 on REJECT)",
      "  --flight <in.wav>                                                    Measure Flight 28-band voiced SVD & vowel sobriety",
      "  --sobriety <in.wav>                                                  Run Anti-Drunk / Anti-Shin-chan vowel sobriety falsifier",
      "  --flight-corpus                                                      Evaluate engine across Astra's 8-sentence Flight corpus",
      "  --caress <in.wav>                                                    Measure Zero-FFT 1D Air-Caress kinematics",
      "  --mimi <in.wav> [--ref <ref.wav>]                                    Run Pure-JS MIMI 0.1 >3 kHz 5ms glitch detector",
      "  --link <in.wav>                                                      Measure Link 01 <3kHz vs >3kHz envelope velocity coherence",
      "  --f0 <Hz>                                                            Haruko/Koharu base F0 in Hz",
      "  --silk-hz <Hz>                                                       LR8 Crystal-to-Silk crossover frequency",
      "  --tilt <dB/oct>                                                      Spectral tilt in dB/oct",
      "  --tempo <rate>                                                       Speaking tempo multiplier",
      "  --async <0..1.5>                                                     Asynchronous jaw/tongue/lip lead-lag scale",
      "  --open-a <0..1.25>                                                   Open-/a/ pharyngeal brightness bloom",
      "  --cons-clarity <0.3..1.6>                                            Japanese consonant clarity scale (default: 1.0)",
      "  --vowel-richness <0..1.4>                                            Multi-axis anatomical vowel richness (default: 1.0; 0=4-axis)",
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


const JIDOU_KANA_MAP = {
  "あ":["a"],"い":["i"],"う":["u"],"え":["e"],"お":["o"],
  "か":["k","a"],"き":["k","i"],"く":["k","u"],"け":["k","e"],"こ":["k","o"],
  "が":["g","a"],"ぎ":["g","i"],"ぐ":["g","u"],"げ":["g","e"],"ご":["g","o"],
  "さ":["s","a"],"し":["sh","i"],"す":["s","u"],"せ":["s","e"],"そ":["s","o"],
  "ざ":["z","a"],"じ":["j","i"],"ず":["z","u"],"ぜ":["z","e"],"ぞ":["z","o"],
  "た":["t","a"],"ち":["ch","i"],"つ":["ts","u"],"て":["t","e"],"と":["t","o"],
  "だ":["d","a"],"ぢ":["j","i"],"づ":["z","u"],"で":["d","e"],"ど":["d","o"],
  "な":["n","a"],"に":["n","i"],"ぬ":["n","u"],"ね":["n","e"],"の":["n","o"],
  "は":["h","a"],"ひ":["h","i"],"ふ":["f","u"],"へ":["h","e"],"ほ":["h","o"],
  "ば":["b","a"],"び":["b","i"],"ぶ":["b","u"],"べ":["b","e"],"ぼ":["b","o"],
  "ぱ":["p","a"],"ぴ":["p","i"],"ぷ":["p","u"],"ぺ":["p","e"],"ぽ":["p","o"],
  "ま":["m","a"],"み":["m","i"],"む":["m","u"],"め":["m","e"],"も":["m","o"],
  "や":["y","a"],"ゆ":["y","u"],"よ":["y","o"],
  "ら":["r","a"],"り":["r","i"],"る":["r","u"],"れ":["r","e"],"ろ":["r","o"],
  "わ":["w","a"],"を":["o"],"ん":["N"],"っ":["cl"],
  "きゃ":["ky","a"],"きゅ":["ky","u"],"きょ":["ky","o"],
  "ぎゃ":["gy","a"],"ぎゅ":["gy","u"],"ぎょ":["gy","o"],
  "しゃ":["sh","a"],"しゅ":["sh","u"],"しょ":["sh","o"],
  "じゃ":["j","a"],"じゅ":["j","u"],"じょ":["j","o"],
  "ちゃ":["ch","a"],"ちゅ":["ch","u"],"ちょ":["ch","o"],
  "にゃ":["ny","a"],"にゅ":["ny","u"],"にょ":["ny","o"],
  "ひゃ":["hy","a"],"ひゅ":["hy","u"],"ひょ":["hy","o"],
  "びゃ":["by","a"],"びゅ":["by","u"],"びょ":["by","o"],
  "ぴゃ":["py","a"],"ぴゅ":["py","u"],"ぴょ":["py","o"],
  "みゃ":["my","a"],"みゅ":["my","u"],"みょ":["my","o"],
  "りゃ":["ry","a"],"りゅ":["ry","u"],"りょ":["ry","o"],
};
function kanaToJidouGuide(kana) {
  const ph = ["sil"];
  let i = 0;
  while (i < kana.length) {
    const ch = kana[i];
    if (" 、。，．！？!?「」『』・".includes(ch)) {
      if (ph[ph.length - 1] !== "pau" && ph[ph.length - 1] !== "sil") ph.push("pau");
      i++; continue;
    }
    const two = kana.slice(i, i + 2);
    if (JIDOU_KANA_MAP[two]) { ph.push(...JIDOU_KANA_MAP[two]); i += 2; continue; }
    if (ch === "ー" && ph.length > 1) { ph.push(ph[ph.length - 1]); i++; continue; }
    if (JIDOU_KANA_MAP[ch]) ph.push(...JIDOU_KANA_MAP[ch]);
    i++;
  }
  if (ph[ph.length - 1] === "pau") ph.pop();
  ph.push("sil");
  return ph;
}

if (runJidouCorpusOracle) {
  const corpus = JSON.parse(fs.readFileSync(new URL("./tools/carbon-eval/corpus_ja.json", import.meta.url), "utf8"));
  const items = corpus.map((item) => {
    const r = speakKanaViaAstraAris(item.kana, { cast: "nukumi", tempo: 1.0 });
    return { id: item.id, samples: r.samples, sr: r.sr, guidePhones: kanaToJidouGuide(item.kana) };
  });
  const oracle = auditJidouBlindSpots(items);
  if (jsonOut) console.log(JSON.stringify(oracle, null, 2));
  else console.log(formatJidouBlindSpotOracleMarkdown(oracle));
  process.exit(0);
}

if (jidouOracleWav) {
  const dec = decodeWav(fs.readFileSync(jidouOracleWav));
  const guidePhones = jidouGuide
    ? jidouGuide.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean)
    : undefined;
  const oracle = auditJidouBlindSpots({
    id: path.basename(jidouOracleWav),
    samples: dec.samples,
    sr: dec.sampleRate,
    ...(guidePhones ? { guidePhones } : {}),
  });
  if (jsonOut) console.log(JSON.stringify(oracle, null, 2));
  else console.log(formatJidouBlindSpotOracleMarkdown(oracle));
  process.exit(0);
}

if (runJidouBench) {
  const rep = runMimiJidouBenchmark();
  if (jsonOut) console.log(JSON.stringify(rep, null, 2));
  else console.log(formatMimiJidouBenchmarkMarkdown(rep));
  process.exit(rep.allPass ? 0 : 1);
}

if (jidouWav) {
  const dec = decodeWav(fs.readFileSync(jidouWav));
  const guidePhones = jidouGuide
    ? jidouGuide.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean)
    : undefined;
  const rep = evaluateMimiJidou(dec.samples, dec.sampleRate, {
    ...(guidePhones ? { guidePhones } : {}),
    returnResynth: Boolean(parrotOutWav),
  });
  if (parrotOutWav && rep.resynth && rep.resynth.samples.length > 0) {
    fs.writeFileSync(parrotOutWav, encodeWav(rep.resynth.samples, rep.resynth.sr));
  }
  const { trajectory12B, resynth, ...cleanRep } = rep;
  if (jsonOut) {
    console.log(JSON.stringify({ file: jidouWav, ...cleanRep }, null, 2));
  } else {
    console.log(
      `[MIMI-Jidou 耳道] ${path.basename(jidouWav)} -> speech=${rep.hasSpeech} (pUtt=${rep.pUtt}) | mode=${rep.mode} | kana="${rep.kana}" [${rep.phones.join(" ")}] | lambda0=${rep.vessel.lambda0} (phar=${rep.vessel.lambdaPharynx}, oral=${rep.vessel.lambdaOral}, alphaOq=${rep.vessel.alphaOq}) | F0=${rep.medianF0Hz}Hz | packet=${rep.packetBytes}B | parrotMAE=${rep.closedLoopErbMaeDb}dB`
    );
  }
  process.exit(0);
}

if (runKoe3Bench) {
  const rep = runKoe3CommonBenchmark({
    ...(koe3BenchWav ? { wavPath: koe3BenchWav } : {}),
    fast: koe3BenchFast,
  });
  if (jsonOut) console.log(JSON.stringify(rep, null, 2));
  else console.log(formatKoe3CommonScorecardMarkdown(rep));
  process.exit(rep.summary.allPass ? 0 : 1);
}

if (akinaAuditWav) {
  const dec = decodeWav(fs.readFileSync(akinaAuditWav));
  const rep = evaluateAkinaHusky(dec.samples, dec.sampleRate, { whisperMode: akinaWhisperMode });
  if (jsonOut) {
    console.log(JSON.stringify({ file: akinaAuditWav, ...rep }, null, 2));
  } else if (mdOut) {
    console.log(formatAkinaAuditMarkdown(rep, path.basename(akinaAuditWav)));
  } else {
    console.log(
      `[Akina 5-Axis Audit] ${path.basename(akinaAuditWav)} -> verdict=${rep.verdict} (${rep.akinaScorePct}%, axes=${rep.passedAxesCount}/5, gates=${rep.allGatesClear ? "ALL_CLEAR" : "FLAGGED"}) | F0=${rep.metrics.medianF0Hz}Hz | swing=${rep.metrics.adductionSwingDb}dB | chirimen=${rep.metrics.chirimenEarlyCents}c->${rep.metrics.chirimenLateCents}c(${rep.metrics.chirimenRateHz}Hz) | air4-10k=${rep.metrics.highBand4k10kPct}% | tailLift=+${rep.metrics.tailExhaleLiftDb}dB`
    );
  }
  process.exit(0);
}

if (runGate) {
  let samples, sr, label;
  if (gateWav) {
    const dec = decodeWav(fs.readFileSync(gateWav));
    samples = dec.samples;
    sr = dec.sampleRate;
    label = path.basename(gateWav);
  } else {
    const phrase = texts.length ? texts.join(" ") : "あした、すきなけしきをみにいこう。";
    const r = runEngine(engine, phrase, { seed, eps, co, inertia, lung, f0, silkHz, tilt, tempo, async: asyncAmt, openA, consClarity, vowelRichness });
    samples = r.samples;
    sr = r.sr;
    label = `${engine} ("${phrase.slice(0, 18)}")`;
  }
  const rep = evaluateUnifiedGate(samples, sr);
  if (jsonOut) {
    const { raw, ...summary } = rep;
    console.log(JSON.stringify({ label, ...summary }, null, 2));
  } else {
    console.log(formatUnifiedGateReport(rep, label));
  }
  process.exit(rep.passed ? 0 : 1);
}

if (sobrietyWav) {
  const dec = decodeWav(fs.readFileSync(sobrietyWav));
  const rep = measureVowelSobriety(dec.samples, dec.sampleRate);
  if (jsonOut) {
    console.log(JSON.stringify({ file: sobrietyWav, ...rep }, null, 2));
  } else {
    console.log(
      `[Vowel Sobriety Guard] ${path.basename(sobrietyWav)} -> status=${rep.status} (${rep.sobrietyScorePct}%) | plateauDrift=${rep.plateauDriftDb}dB | pharyngealComb=${rep.pharyngealCombDb}dB | flags=[${rep.flags.join(",")}]`
    );
  }
  process.exit(0);
}

if (flightWav) {
  const dec = decodeWav(fs.readFileSync(flightWav));
  const rep = measureFlightVowelSvd(dec.samples, dec.sampleRate);
  if (jsonOut) {
    console.log(JSON.stringify({ file: flightWav, ...rep }, null, 2));
  } else {
    console.log(
      `[Flight 28-Band SVD] ${path.basename(flightWav)} -> tractSvd90=${rep.tractSvd90} (wavSvd90=${rep.svd90}) | tractTop2=${rep.tractTop2SharePct}% | weight2Dir=${rep.weight2DirSharePct}% | sobriety=${rep.sobriety.status}(${rep.sobriety.sobrietyScorePct}%) | fast12Hz=${rep.fastMod12HzPct}%`
    );
  }
  process.exit(0);
}

if (runFlightCorpus) {
  const rep = evaluateFlight8Corpus((line) =>
    runEngine(engine, line, { seed, eps, co, inertia, lung, f0, silkHz, tilt, tempo, async: asyncAmt, openA, consClarity, vowelRichness, huskyBreath, chirimenCents, swing, jawClose, nasalVeil, tsuyaGloss, tailBreathMs })
  );
  if (jsonOut) {
    console.log(JSON.stringify({ engine, vowelRichness: vowelRichness ?? 1.0, ...rep }, null, 2));
  } else {
    console.log(
      `[Flight 8-Sentence Corpus] engine=${engine} (vowelRichness=${vowelRichness ?? 1.0}) -> tractSvd90=${rep.pooledTractSvd90} (med=${rep.medianLineTractSvd90}, perLine=[${rep.perLineTractSvd90.join(",")}]) | tractTop2=${rep.pooledTractTop2SharePct}% | weight2Dir=${rep.pooledWeight2DirSharePct}% | sobriety=${rep.sobrietyPassCount}/8 (maxDrift=${rep.maxPlateauDriftDb}dB, maxComb=${rep.maxPharyngealCombDb}dB)`
    );
  }
  process.exit(0);
}

if (linkWav) {
  const dec = decodeWav(fs.readFileSync(linkWav));
  const rep = measureCrossBandLink1D(dec.samples, dec.sampleRate);
  if (jsonOut) {
    console.log(JSON.stringify({ file: linkWav, ...rep }, null, 2));
  } else {
    console.log(`[Link 01 Cross-Band] ${path.basename(linkWav)} -> status=${rep.status} | diffCosine=${rep.diffCosine} | balanceMad=${rep.balanceMadDb}dB (frames=${rep.activeFrames})`);
  }
  process.exit(0);
}

if (mimiWav) {
  const dec = decodeWav(fs.readFileSync(mimiWav));
  const refDec = refWav ? decodeWav(fs.readFileSync(refWav)) : null;
  const rep = evaluateMimi01(dec.samples, dec.sampleRate, refDec ? refDec.samples : null);
  if (jsonOut) {
    console.log(JSON.stringify({ file: mimiWav, ...rep }, null, 2));
  } else {
    const solo = rep.rules.SOLO;
    console.log(`[MIMI 0.1] ${path.basename(mimiWav)} -> SOLO=${solo.status} (events=${solo.count}, maxViolation=${solo.maxViolationDb}dB, frames=${solo.evaluatedFrames})`);
    if (rep.rules.REF) {
      const r = rep.rules.REF;
      console.log(`           REF=${r.status} (events=${r.count}, maxViolation=${r.maxViolationDb}dB)`);
    }
  }
  process.exit(0);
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
  const mimi = evaluateMimi01(dec.samples, dec.sampleRate);
  const flight = measureFlightVowelSvd(dec.samples, dec.sampleRate);
  if (jsonOut) {
    const { lag, ...rest } = m16;
    console.log(JSON.stringify({ file: inspectWav, lagSummary: lag.summary, airCaress: caress, mimi: mimi.rules.SOLO, flight, ...rest }, null, 2));
  } else {
    console.log(formatLabReport(path.basename(inspectWav), m16.axes10));
    console.log(`  Verdict: ${m16.verdict} | Caress=${caress.caressScorePct}% (jerk=${caress.jerkToVelRatio}) | MIMI=${mimi.rules.SOLO.status}(${mimi.rules.SOLO.count}) | FlightSVD=${flight.tractSvd90}(w2=${flight.weight2DirSharePct}%) | cavityTau=${m16.lag.summary.cavityMedianMs}ms`);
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
    const r = runEngine(eng, phrase, { seed, vowelRichness });
    const rep = evaluate10Axes(r.samples, r.sr);
    const caress = measureAirCaress1D(r.samples, r.sr);
    const mimi = evaluateMimi01(r.samples, r.sr);
    const link = measureCrossBandLink1D(r.samples, r.sr);
    const flight = measureFlightVowelSvd(r.samples, r.sr);
    results[eng] = { ...rep, airCaress: caress, mimi: mimi.rules.SOLO, crossBandLink: link, flight };
    if (!jsonOut) {
      console.log(
        formatLabReport(eng, rep) +
          `\n  Caress : score=${caress.caressScorePct}% jerk=${caress.jerkToVelRatio} | MIMI=${mimi.rules.SOLO.status}(${mimi.rules.SOLO.count}) | Link=${link.diffCosine}(${link.status}) | FlightSVD=${flight.tractSvd90}(w2=${flight.weight2DirSharePct}%)`
      );
    }
  }
  if (jsonOut) console.log(JSON.stringify({ phrase, seed, results }, null, 2));
  process.exit(0);
}

const phrase = texts.join(" ").trim() || BENCH_PHRASE;
const res = runEngine(engine, phrase, { seed, eps, co, inertia, lung, f0, silkHz, tilt, tempo, async: asyncAmt, openA, consClarity, vowelRichness, huskyBreath, chirimenCents, swing, jawClose, nasalVeil, tsuyaGloss, tailBreathMs });
const rep = evaluate10Axes(res.samples, res.sr);
const caress = measureAirCaress1D(res.samples, res.sr);
const mimi = evaluateMimi01(res.samples, res.sr);
const flight = measureFlightVowelSvd(res.samples, res.sr);
if (outPath) {
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, res.wav);
}
if (jsonOut) {
  console.log(JSON.stringify({ engine, phrase, outPath, airCaress: caress, mimi: mimi.rules.SOLO, flight, ...rep }, null, 2));
} else {
  console.log(formatLabReport(engine, rep));
  console.log(`  Caress : score=${caress.caressScorePct}% jerk=${caress.jerkToVelRatio} | MIMI=${mimi.rules.SOLO.status}(${mimi.rules.SOLO.count}) | FlightSVD=${flight.tractSvd90} (top2=${flight.tractTop2SharePct}%, w2=${flight.weight2DirSharePct}%)`);
  if (outPath) console.log(`Saved WAV -> ${outPath}`);
}
