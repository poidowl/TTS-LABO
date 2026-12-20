#!/usr/bin/env node
/**
 * cli.mjs — TTS研究所 (tts-lab v1.2.0-core) Zero-Dependency Node.js CLI
 *
 * Supports:
 *   - Multi-engine synthesis (-e haruko|koharu|sayo|tsuya_*|tsuya_synergy|tsuya_fullear|tsuya_noisering_v0|tsuya_colloquial|hanabi|hanabi_shakudama|husky|demon_fs01|demon_fs01_boy|carbon_synergy|astra_silk|solo02|chimera|astra|hikkoshi|kusanagi|bioref)
 *   - 52-Byte KOE1 Non-Linear Phonetic Elasticity (--rate <0.55..2.0>, e.g. -e tsuya_synergy --rate 1.35 or 1.55)
 *   - Unrigged 10-Gate Full-Ear Audit (--gate -e <engine> "<text>" | --gate <audio.wav> [--expect "<text>"])
 *   - Cinderella Glassbox Perceptual Ear v0.8 (--cinderella [in.wav|in.koe] [--ref <ref.wav|ref.koe>])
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
import { fileURLToPath } from "node:url";
import {
  synthKarui,
  synthChimera01,
  synthKuda,
  synthHikkoshi,
  synthKusanagi,
  synthCarbonKoe,
  synthBioReference,
  applyTsuyaVoiceKoeShader,
  encodeKaruiToKoe,
  warpKoePhoneticElastic,
  renderKoeElasticSynergy48k,
  renderKoeFullEar48k,
  falsifiedCoreRendererVariants,
  applyColloquialPhonologyKoe,
  coupleParsevalGlottalSilk48k,
  renderHanabi,
  renderHuskyV3,
  synthesizeDemonFs01,
  inspectSingle,
  inspectPair,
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
  synthGrok,
  resolveGrokEngine,
  evaluateUnifiedGate,
  evaluateFullEarGate,
  evaluateBroadcastAirGate,
  formatUnifiedGateReport,
  evaluateBlindPhoneticAsr,
  falsifiedBlindAsrVariants,
  computeLevenshteinPhoneticScore,
  decimate48kTo24kAir,
  auditSpectralApparition1D,
} from "./src/index.mjs";
import { renderLagPng } from "./src/render_lag_png.mjs";

const BENCH_PHRASE = "わたし、にほんご、ちょっとしゃべれます。きょうも、きっと、うまくいくよ";

export function runEngine(engine, text, opts = {}) {
  const seed = opts.seed ?? 2026;
  // Haruko family and Astra Solo 02 share synthGrok. `astra` / `astra_silk` stay KUDA presets below.
  if (resolveGrokEngine(engine)) {
    return synthGrok(text, { ...opts, ...(opts.rate !== undefined ? { rate: opts.rate } : {}), engine });
  }
  if (engine === "tsuya_synergy" || engine === "tsuya_colloquial" || engine === "tsuya_fullear") {
    const koe = applyTsuyaVoiceKoeShader(encodeKaruiToKoe(text).koeBytes);
    const speedScale = opts.rate ?? opts.tempo ?? 1.0;
    const syn = renderKoeFullEar48k(koe, {
      seed,
      speedScale,
      ...(opts.colloquial !== undefined ? { colloquialAmount: opts.colloquial } : {}),
    });
    return { samples: syn.pcm, sr: syn.sr, wav: encodeWav(syn.pcm, syn.sr), koeBytes: syn.koeBytes };
  }
  if (engine === "tsuya_noisering_v0") {
    const koe = applyTsuyaVoiceKoeShader(encodeKaruiToKoe(text).koeBytes);
    const speedScale = opts.rate ?? opts.tempo ?? 1.0;
    const syn = falsifiedCoreRendererVariants.H25_v0_rigged3GateNoiseRing88Tap(koe, { seed, speedScale });
    return { samples: syn.pcm, sr: syn.sr, wav: encodeWav(syn.pcm, syn.sr), koeBytes: koe };
  }
  if (engine === "hanabi" || engine === "hanabi_hitotsubu" || engine === "hanabi_shakudama") {
    const koe = applyTsuyaVoiceKoeShader(encodeKaruiToKoe(text).koeBytes);
    const speedScale = opts.rate ?? opts.tempo ?? 1.0;
    const colloquialAmount = opts.colloquial ?? 1.0;
    const warped = warpKoePhoneticElastic(koe, { speedScale }).koeBytes;
    const scoreKoe = colloquialAmount > 0 ? applyColloquialPhonologyKoe(warped, { speedScale, colloquialAmount }) : warped;
    const preset = engine === "hanabi_shakudama" ? "shakudama" : "hitotsubu";
    const ren = renderHanabi(scoreKoe, preset);
    return { samples: ren.samples, sr: ren.sr, wav: encodeWav(ren.samples, ren.sr), koeBytes: scoreKoe };
  }
  if (engine === "husky" || engine === "husky_v8") {
    const koe = applyTsuyaVoiceKoeShader(encodeKaruiToKoe(text).koeBytes);
    const speedScale = opts.rate ?? opts.tempo ?? 1.0;
    const colloquialAmount = opts.colloquial ?? 1.0;
    const warped = warpKoePhoneticElastic(koe, { speedScale }).koeBytes;
    const scoreKoe = colloquialAmount > 0 ? applyColloquialPhonologyKoe(warped, { speedScale, colloquialAmount }) : warped;
    const ren = renderHuskyV3(scoreKoe, "v8_fusion");
    return { samples: ren.samples, sr: ren.sr, wav: encodeWav(ren.samples, ren.sr), koeBytes: scoreKoe };
  }
  if (engine === "demon_fs01" || engine === "demon_fs01_boy") {
    const isBoy = engine === "demon_fs01_boy";
    const speedScale = opts.rate ?? opts.tempo ?? 1.0;
    const mora = Math.max(72, Math.round(138 / Math.max(0.55, speedScale)));
    const ren = synthesizeDemonFs01(text, {
      voice: isBoy ? "boy" : "girl",
      ...(opts.f0 !== undefined ? { pitch: opts.f0 } : isBoy ? { pitch: 162.0 } : {}),
      mora,
      seed,
    });
    return { samples: ren.pcm, sr: ren.sr, wav: ren.wav, fs01Bytes: ren.fs01 };
  }
  if (engine === "carbon_synergy") {
    const base = synthCarbonKoe(text, { frontend: "kusanagi", seed });
    const speedScale = opts.rate ?? opts.tempo ?? 1.0;
    if (Math.abs(speedScale - 1.0) > 1e-4 && base.koeBytes) {
      const syn = renderKoeElasticSynergy48k(base.koeBytes, { seed, speedScale, targetVoicedAirRatio: 0.0125 });
      return { samples: syn.pcm, sr: syn.sr, wav: encodeWav(syn.pcm, syn.sr), koeBytes: syn.koeBytes };
    }
    const coupled = Float32Array.from(
      coupleParsevalGlottalSilk48k(base.samples, { sr: base.sr, targetVoicedAirRatio: 0.0125 })
    );
    return { samples: coupled, sr: base.sr, wav: encodeWav(coupled, base.sr), koeBytes: base.koeBytes };
  }
  if (engine === "astra_silk") {
    return synthKuda(text, { preset: "astra_silk", srOut: 44100, seed });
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
  throw new Error(
    `Unknown engine: ${engine} (expected haruko|koharu|sayo|tsuya_neon|tsuya_deep|tsuya_fresh|tsuya_synergy|tsuya_colloquial|hanabi|hanabi_shakudama|husky|demon_fs01|demon_fs01_boy|carbon_synergy|astra_silk|solo02|karui|sotto|kibi|tsuya|chimera|astra|hikkoshi|kusanagi|bioref)`
  );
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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
const argv = process.argv.slice(2);
let engine = "haruko";
let outPath = null;
let inspectWav = null;
let caressWav = null;
let mimiWav = null;
let linkWav = null;
let flightWav = null;
let sobrietyWav = null;
let runFlightCorpus = false;
let refWav = null;
let lagPngIn = null;
let runBench = false;
let runAudit = false;
let runGate = false;
let gateWav = null;
let air24k = false;
let runApparition = false;
let apparitionWav = null;
let runCinderella = false;
let cinderellaIn = null;
let runBlindAsr = false;
let blindAsrWav = null;
let expectText = null;
let mdOut = false;
let jsonOut = false;
let seed = 2026;
let eps, co, inertia, lung, f0, silkHz, tilt, tempo, rate, colloquial, asyncAmt, openA, consClarity, vowelRichness;
const idealDirs = [];
const candDirs = [];
const texts = [];

for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--bench") runBench = true;
  else if (a === "--audit") runAudit = true;
  else if (a === "--gate") {
    runGate = true;
    if (argv[i + 1] && !argv[i + 1].startsWith("-") && /\.wav$/i.test(argv[i + 1])) {
      gateWav = argv[++i];
    }
  } else if (a === "--air-24k") {
    air24k = true;
  } else if (a === "--apparition") {
    runApparition = true;
    if (argv[i + 1] && !argv[i + 1].startsWith("-") && /\.wav$/i.test(argv[i + 1])) {
      apparitionWav = argv[++i];
    }
  } else if (a === "--cinderella") {
    runCinderella = true;
    if (argv[i + 1] && !argv[i + 1].startsWith("-") && /\.(wav|koe)$/i.test(argv[i + 1])) {
      cinderellaIn = argv[++i];
    }
  } else if (a === "--blind-asr") {
    runBlindAsr = true;
    if (argv[i + 1] && !argv[i + 1].startsWith("-") && /\.wav$/i.test(argv[i + 1])) {
      blindAsrWav = argv[++i];
    }
  } else if (a === "--expect") {
    expectText = argv[++i];
  } else if (a === "--flight-corpus") runFlightCorpus = true;
  else if (a === "--markdown" || a === "--md") mdOut = true;
  else if (a === "--json" || (a === "--format" && argv[i + 1] === "json")) {
    if (a === "--format") i++;
    jsonOut = true;
  } else if (a === "-e" || a === "--engine") engine = argv[++i];
  else if (a === "-o" || a === "--out") outPath = argv[++i];
  else if (a === "--inspect") inspectWav = argv[++i];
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
  else if (a === "--rate") rate = Number(argv[++i]);
  else if (a === "--colloquial") colloquial = Number(argv[++i]);
  else if (a === "--async") asyncAmt = Number(argv[++i]);
  else if (a === "--open-a") openA = Number(argv[++i]);
  else if (a === "--cons-clarity") consClarity = Number(argv[++i]);
  else if (a === "--vowel-richness") vowelRichness = Number(argv[++i]);
  else if (a === "--eps") eps = Number(argv[++i]);
  else if (a === "--co") co = Number(argv[++i]);
  else if (a === "--inertia") inertia = Number(argv[++i]);
  else if (a === "--lung") lung = Number(argv[++i]);
  else if (a === "-h" || a === "--help") {
    console.log([
      "Usage:",
      "  node cli.mjs [options] \"<日本語テキスト>\"",
      "  node cli.mjs --cinderella [audio.wav|score.koe] [--ref <ref.wav|ref.koe>] [--json]",
      "  node cli.mjs --cinderella -e <engine> [--rate <scale>] [\"<テキスト>\"] [--json]",
      "  node cli.mjs --gate [--air-24k] <audio.wav> [--expect \"<テキスト>\"] [--json]",
      "  node cli.mjs --gate [--air-24k] -e <engine> [\"<テキスト>\"] [--json]",
      "  node cli.mjs --flight <audio.wav> [--json]",
      "  node cli.mjs --flight-corpus [-e haruko] [--vowel-richness 1.0] [--json]",
      "  node cli.mjs --caress <audio.wav> [--json]",
      "  node cli.mjs --mimi <audio.wav> [--ref <ref.wav>] [--json]",
      "  node cli.mjs --link <audio.wav> [--json]",
      "  node cli.mjs --audit [--ideal-dir <local_wav_dir>] [--cand-dir <dir>] [--markdown|--json]",
      "  node cli.mjs --lag-png <input.wav> -o <lag_skeleton.png>",
      "  node cli.mjs --inspect <audio.wav> [--json]",
      "  node cli.mjs --bench [--json]",
      "",
      "Options:",
      "  -e, --engine <haruko|koharu|sayo|tsuya_neon|tsuya_deep|tsuya_fresh|tsuya_synergy|tsuya_colloquial|carbon_synergy|astra_silk|solo02|karui|chimera|astra|hikkoshi|kusanagi|bioref>",
      "  -o, --out <file>                                                     Output WAV or PNG file path",
      "  --cinderella [in.wav|in.koe] [--ref <ref>]                           Run Cinderella Glassbox Perceptual Ear v0.8 (4-bucket inspector)",
      "  --rate <0.55..2.0>                                                   Non-linear phonetic elasticity speaking speed (KOE1 H13-v1 / Solo02)",
      "  --gate [in.wav]                                                      Run strict Unified Quality Gate (all 8 checks, exit 1 on REJECT)",
      "  --flight <in.wav>                                                    Measure Flight 28-band voiced SVD & vowel sobriety",
      "  --sobriety <in.wav>                                                  Run Anti-Drunk / Anti-Shin-chan vowel sobriety falsifier",
      "  --flight-corpus                                                      Evaluate engine across Astra's 8-sentence Flight corpus",
      "  --caress <in.wav>                                                    Measure Zero-FFT 1D Air-Caress kinematics",
      "  --mimi <audio.wav> [--ref <ref.wav>]                                 Run Pure-JS MIMI 0.1 >3 kHz 5ms glitch detector",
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

if (runBlindAsr) {
  let samples, sr, label, targetText;
  if (blindAsrWav) {
    const dec = decodeWav(fs.readFileSync(blindAsrWav));
    samples = dec.samples;
    sr = dec.sampleRate;
    label = path.basename(blindAsrWav);
    targetText = expectText || texts.join(" ") || "ちょっときいて、あさひがしずかにうみをてらす。";
  } else {
    targetText = expectText || (texts.length ? texts.join(" ") : "ちょっときいて、あさひがしずかにうみをてらす。");
    const r = runEngine(engine, targetText, { seed, eps, co, inertia, lung, f0, silkHz, tilt, tempo, rate, colloquial, async: asyncAmt, openA, consClarity, vowelRichness });
    samples = r.samples;
    sr = r.sr;
    label = `${engine}${rate ? `@${rate}x` : ""}`;
  }
  const rep = evaluateBlindPhoneticAsr(samples, sr, targetText);
  const rawV0 = falsifiedBlindAsrVariants.H23_v0a_rawCarbonLpc(samples, sr);
  const v0Score = computeLevenshteinPhoneticScore(rep.expectedTokens, rawV0.tokens);
  if (jsonOut) {
    console.log(JSON.stringify({ label, text: targetText, ...rep, falsifiedCarbonV0AccuracyPct: v0Score.accuracyPct, falsifiedCarbonV0Tokens: rawV0.tokens }, null, 2));
  } else {
    console.log(
      `[Blind Phoneme ASR H23-v1] ${label} -> ${rep.pass ? "PASS" : "REJECT"} | acc=${rep.accuracyPct}% (CER=${rep.cerPct}%, rawCarbonV0=${v0Score.accuracyPct}%) | Q=${rep.decodedSokuonCount}/${rep.expectedSokuonCount} | span=${rep.cochlearVowelSpanDb}dB | F0=${rep.medianF0Hz}Hz`
    );
    console.log(`  expected : ${rep.expectedTokens.join("")}`);
    console.log(`  decoded  : ${rep.decodedTokens.join("")}${rep.reasons.length ? `  [reasons: ${rep.reasons.join(", ")}]` : ""}`);
  }
  process.exit(rep.pass ? 0 : 1);
}

if (runCinderella) {
  let target, label;
  if (cinderellaIn) {
    target = cinderellaIn;
    label = path.basename(cinderellaIn);
  } else {
    const phrase = texts.length ? texts.join(" ") : "あさひがしずかにうみをてらす。";
    const r = runEngine(engine, phrase, { seed, eps, co, inertia, lung, f0, silkHz, tilt, tempo, rate, colloquial, async: asyncAmt, openA, consClarity, vowelRichness });
    target = { samples: r.samples, sr: r.sr };
    label = `${engine}${rate ? `@${rate}x` : ""} ("${phrase.slice(0, 18)}")`;
  }
  const rep = refWav ? inspectPair(refWav, target, { seed }) : inspectSingle(target, { seed });
  if (jsonOut) {
    console.log(JSON.stringify({ label, ...rep }, null, 2));
  } else if (rep.mode === "pair") {
    console.log(
      `[Cinderella Glassbox Pair] ${label} vs ${path.basename(refWav)} -> ltMAE=${rep.summary.longTermSpectrumMaeDb}dB | maskedMAE=${rep.summary.maskedGlobalMaeDb}dB | dFormant=${rep.summary.deltaFormantErb}ERB | crestRatio=${rep.summary.formantCrestRatio}x`
    );
    console.log(`  likely_noticed (${rep.likely_noticed.length})          : ${rep.likely_noticed.map((x) => x.kind).join(", ") || "none"}`);
    console.log(`  likely_unnoticed (${rep.likely_unnoticed.length})        : ${rep.likely_unnoticed.slice(0, 5).map((x) => x.kind).join(", ") || "none"}`);
    console.log(`  stream_segregation_risk (${rep.stream_segregation_risk.length}) : ${rep.stream_segregation_risk.map((x) => x.kind).join(", ") || "none"}`);
    console.log(`  insufficient_evidence (${rep.insufficient_evidence.length})   : ${rep.insufficient_evidence.map((x) => x.kind).join(", ") || "none"}`);
  } else {
    const m = rep.models;
    console.log(
      `[Cinderella Glassbox Single] ${label} -> D_aud=${m.dModel.medianD} | H1HalfLock=${m.modulationModel.f0HalfCorr} | airGap=${m.fateModel.airCoreGapDb}dB | warble=${m.surpriseModel.meanWarble} | sylMod=${m.prosodyModel.syllabicModDepth}`
    );
    console.log(`  likely_noticed (${rep.likely_noticed.length})          : ${rep.likely_noticed.map((x) => x.kind).join(", ") || "none"}`);
    console.log(`  stream_segregation_risk (${rep.stream_segregation_risk.length}) : ${rep.stream_segregation_risk.map((x) => x.kind).join(", ") || "none"}`);
    console.log(`  insufficient_evidence (${rep.insufficient_evidence.length})   : ${rep.insufficient_evidence.map((x) => x.kind).join(", ") || "none"}`);
  }
  process.exit(0);
}

if (runGate) {
  let samples, sr, label, targetText = null;
  if (!gateWav && texts.length >= 1 && /\.wav$/i.test(texts[0]) && fs.existsSync(texts[0])) {
    gateWav = texts.shift();
  }
  if (gateWav) {
    const dec = decodeWav(fs.readFileSync(gateWav));
    samples = dec.samples;
    sr = dec.sampleRate;
    label = `${path.basename(gateWav)}${air24k ? " [24kHz-AIR]" : ""}`;
    targetText = expectText || (texts.length ? texts.join(" ") : null);
  } else {
    const phrase = expectText || (texts.length ? texts.join(" ") : "ちょっときいて、あさひがしずかにうみをてらす。");
    const r = runEngine(engine, phrase, { seed, eps, co, inertia, lung, f0, silkHz, tilt, tempo, rate, colloquial, async: asyncAmt, openA, consClarity, vowelRichness });
    samples = r.samples;
    sr = r.sr;
    targetText = phrase;
    label = `${engine}${rate ? `@${rate}x` : ""}${air24k ? " [24kHz-AIR]" : ""} ("${phrase.slice(0, 18)}")`;
  }
  const rep = air24k
    ? evaluateBroadcastAirGate(samples, sr, targetText)
    : targetText
      ? evaluateFullEarGate(samples, sr, targetText)
      : evaluateUnifiedGate(samples, sr);
  if (jsonOut) {
    const { raw, ...summary } = rep;
    console.log(JSON.stringify({ label, ...summary }, null, 2));
  } else {
    console.log(formatUnifiedGateReport(rep, label));
  }
  process.exit(rep.passed ? 0 : 1);
}

if (runApparition) {
  let samples, sr, label;
  if (!apparitionWav && texts.length >= 1 && /\.wav$/i.test(texts[0]) && fs.existsSync(texts[0])) {
    apparitionWav = texts.shift();
  }
  if (apparitionWav) {
    const dec = decodeWav(fs.readFileSync(apparitionWav));
    samples = dec.samples;
    sr = dec.sampleRate;
    label = path.basename(apparitionWav);
  } else {
    const phrase = expectText || (texts.length ? texts.join(" ") : "ちょっときいて、あさひがしずかにうみをてらす。");
    const r = runEngine(engine, phrase, { seed, eps, co, inertia, lung, f0, silkHz, tilt, tempo, rate, colloquial, async: asyncAmt, openA, consClarity, vowelRichness });
    samples = r.samples;
    sr = r.sr;
    label = `${engine}${rate ? `@${rate}x` : ""}`;
  }
  const evalStream = air24k ? decimate48kTo24kAir(samples, sr) : { samples24k: samples, sr24k: sr };
  const rep = auditSpectralApparition1D(evalStream.samples24k, evalStream.sr24k);
  if (jsonOut) {
    console.log(JSON.stringify({ label, sampleRate: evalStream.sr24k, ...rep }, null, 2));
  } else {
    console.log(
      `[Spectral Apparition H30-v1] ${label} (${evalStream.sr24k}Hz) -> ${rep.pass ? "PASS" : "REJECT"} | chirp=${rep.chirpAbsMed}rad (cv=${rep.chirpFrozenCv}) | kurt=${rep.glotKurtMed} | midCoh=${rep.midCohMed} (p25=${rep.midCohP25}, jump=${rep.midCohJumpP90}) | f0Curv=${rep.pitchCurveRatio}${rep.reasons.length ? ` | reasons=[${rep.reasons.join(",")}]` : ""}`
    );
  }
  process.exit(rep.pass ? 0 : 1);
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
    runEngine(engine, line, { seed, eps, co, inertia, lung, f0, silkHz, tilt, tempo, rate, colloquial, async: asyncAmt, openA, consClarity, vowelRichness })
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
  const engines = ["haruko", "koharu", "chimera", "astra", "astra_silk", "tsuya_synergy", "hikkoshi", "kusanagi"];
  const results = {};
  for (const eng of engines) {
    const r = runEngine(eng, phrase, { seed, rate, vowelRichness });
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
const res = runEngine(engine, phrase, { seed, eps, co, inertia, lung, f0, silkHz, tilt, tempo, rate, colloquial, async: asyncAmt, openA, consClarity, vowelRichness });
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
}
