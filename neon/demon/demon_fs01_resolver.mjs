/**
 * neon/demon/demon_fs01_resolver.mjs
 *
 * Direct Japanese Kana/Text -> Standard 52 B/10ms FS01 -> 48 kHz PCM ("demon" voice).
 *
 * Zero neural weights. Zero recorded audio. Zero external dependencies.
 * Zero KOE1 F0-buzzer bottleneck: compiles directly to Astra-compatible FS01
 * (10 independent sinusoidal atoms + 12 geometric residual bands @ 48 kHz)
 * decoded by untouched `neon/fs01/fs01_codec.mjs`.
 */

import { compileKoeScript } from "../../concepts/koe-script/src/koe_script.mjs";
import {
  FS01_SR,
  FS01_HOP,
  FS01_ATOMS,
  FS01_RES_BANDS,
  FS01_RES_EDGES,
  buildFs01Bytes,
  decodeFs01,
} from "../fs01/fs01_codec.mjs";

const TWO_PI = 2 * Math.PI;

export const DEMON_FS01_DEFAULTS = Object.freeze({
  voice: "girl",      // "girl" (default demon) | "boy"
  style: "natural",   // "natural" | "burikko" (1980 Seiko-chan debut idol-cute)
  pitch: 288.0,       // Median speaking F0 (Hz) — allows real demon's 233-367 Hz (+6.2 st) cute swing
  mora: 136,          // Nimble base pace (ms/mora) with elastic phrase-level rhythm
  contrast: 1.15,     // Expressive pitch contour swing
  declination: 0.90,  // Natural phrase declination
  residualScale: 1.0, // Standard FS01 residual scale
  seed: 20260418,
});

// REAL demon measured 5-vowel LPC formant voiceprint [F1, F2, F3, F4, F5] (Hz)
const VOWEL_FORMANTS = Object.freeze({
  a:        [1020, 1755, 2860, 4050, 5250],
  i:        [ 330, 3120, 3720, 4550, 5400],
  u:        [ 380, 2450, 2960, 4180, 5250],
  e:        [ 570, 2760, 3380, 4350, 5300],
  o:        [ 520, 1320, 2790, 4050, 5150],
  N:        [ 310, 1480, 2850, 4080, 5050],
  w:        [ 350, 1020, 2800, 4050, 5020],
  y:        [ 330, 3050, 3680, 4500, 5350],
  voicebar: [ 240, 1280, 2780, 4000, 4950],
});

const VOWEL_GAINS = Object.freeze({
  a:        [12.5, 13.0,  8.0],
  i:        [ 7.5, 14.5,  9.5],
  u:        [ 7.8, 12.2,  7.5],
  e:        [11.8, 14.2,  9.2],
  o:        [12.2, 11.8,  6.8],
  N:        [ 9.0,  4.0,  4.5],
  w:        [ 8.5, 11.2,  5.0],
  y:        [ 8.5, 15.0, 10.0],
  voicebar: [ 8.0, -4.0, -6.0],
});

const CONS_LOCI = Object.freeze({
  p:  [280, 1050, 2950],
  b:  [280, 1050, 2950],
  m:  [290, 1150, 2980],
  t:  [300, 2320, 3350],
  d:  [300, 2320, 3350],
  n:  [300, 2280, 3320],
  r:  [320, 2180, 3220],
  s:  [310, 2380, 3380],
  z:  [310, 2380, 3380],
  sh: [310, 2860, 3580],
  j:  [310, 2860, 3580],
  ch: [310, 2860, 3580],
  k:  [310, 2150, 3120],
  g:  [310, 2150, 3120],
  h:  [460, 1980, 3320],
  f:  [300, 1180, 3000],
});

const KANA_CONS_MAP = Object.freeze({
  か:"k",き:"k",く:"k",け:"k",こ:"k",が:"g",ぎ:"g",ぐ:"g",げ:"g",ご:"g",
  さ:"s",し:"sh",す:"s",せ:"s",そ:"s",ざ:"z",じ:"j",ず:"z",ぜ:"z",ぞ:"z",
  た:"t",ち:"ch",つ:"t",て:"t",と:"t",だ:"d",ぢ:"j",づ:"z",で:"d",ど:"d",
  な:"n",に:"n",ぬ:"n",ね:"n",の:"n",は:"h",ひ:"h",ふ:"f",へ:"h",ほ:"h",
  ば:"b",び:"b",ぶ:"b",べ:"b",ぼ:"b",ぱ:"p",ぴ:"p",ぷ:"p",ぺ:"p",ぽ:"p",
  ま:"m",み:"m",む:"m",め:"m",も:"m",ら:"r",り:"r",る:"r",れ:"r",ろ:"r",
});

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const mix = (a, b, u) => a + (b - a) * u;
const bell = (x, c, w) => Math.exp(-0.5 * ((x - c) / w) ** 2);
const dbToLin = (db) => Math.pow(10, db / 20);

function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getFormants(v) {
  return VOWEL_FORMANTS[v] || VOWEL_FORMANTS.a;
}
function getGains(v) {
  return VOWEL_GAINS[v] || VOWEL_GAINS.a;
}

function inferLocus(airKey, label) {
  const lbl = label || "";
  if (lbl.length > 0 && KANA_CONS_MAP[lbl[0]]) return CONS_LOCI[KANA_CONS_MAP[lbl[0]]];
  const key = (airKey || "").toLowerCase();
  if (key && CONS_LOCI[key]) return CONS_LOCI[key];
  if (key.startsWith("k")) return CONS_LOCI.k;
  if (key.startsWith("t")) return CONS_LOCI.t;
  if (key.startsWith("ch") || key.startsWith("sh")) return CONS_LOCI.sh;
  if (key.startsWith("p")) return CONS_LOCI.p;
  return null;
}

function normalizeOptions(options = {}) {
  const voice = options.voice ?? DEMON_FS01_DEFAULTS.voice;
  if (voice !== "girl" && voice !== "boy") {
    throw new RangeError(`demon_fs01_resolver: invalid voice '${voice}'`);
  }
  const style = options.style ?? DEMON_FS01_DEFAULTS.style;
  if (style !== "natural" && style !== "burikko") {
    throw new RangeError(`demon_fs01_resolver: invalid style '${style}'`);
  }
  const base = voice === "boy"
    ? { ...DEMON_FS01_DEFAULTS, voice: "boy", style, pitch: 242.0 }
    : style === "burikko"
      ? { ...DEMON_FS01_DEFAULTS, voice: "girl", style: "burikko", pitch: 342.0, mora: 116, contrast: 1.38, declination: 0.25 }
      : DEMON_FS01_DEFAULTS;
  const p = { ...base, ...options, voice, style };
  p.seed = (Number(p.seed) >>> 0) || DEMON_FS01_DEFAULTS.seed;
  return p;
}

/**
 * Compile Japanese kana/text into a 10 ms frame plan with real-demon pacing,
 * 62-85 ms unhurried stop closures, continuous intervocalic /g/, and downward-smiling F0.
 */
function buildFramePlan(text, p) {
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("demon_fs01_resolver: text must be a non-empty string");
  }
  const trimmed = text.trim();
  const script = trimmed.startsWith("@") ? trimmed : `@demon: ${trimmed}`;
  const css = `@voice demon { pitch: ${p.pitch.toFixed(1)}Hz; mora: ${Math.round(p.mora)}ms; swing: 5.4st; tail: natural; }`;
  const { keyframes } = compileKoeScript(script, css, "demon");

  // Extract clause-ending punctuation sequence so comma (、), period (。), and question (？)
  // each get their own authentic demon melody instead of repeating one monotonous tune!
  const clauseDelims = trimmed.match(/[、,。．.？?！!]/g) || [];
  const kfMoraIdx = new Int32Array(keyframes.length).fill(-1);
  const kfMoraTotal = new Int32Array(keyframes.length).fill(1);
  const kfClauseKind = new Uint8Array(keyframes.length); // 0=short/neutral, 1=comma, 2=period, 3=question
  const kfPhraseIdx = new Int32Array(keyframes.length).fill(0);

  let phraseCounter = 0;
  for (let pa = 0, pb; pa < keyframes.length; pa = pb) {
    if (keyframes[pa].kind === "silence") {
      pb = pa + 1;
      continue;
    }
    pb = pa + 1;
    while (pb < keyframes.length && keyframes[pb].kind !== "silence") pb++;
    const delim = clauseDelims[phraseCounter] || "";
    let cKind = 0;
    if (delim === "？" || delim === "?") cKind = 3;
    else if (delim === "、" || delim === ",") cKind = 1;
    else if (delim === "。" || delim === "．" || delim === "." || delim === "！" || delim === "!") cKind = 2;

    let mCount = 0;
    for (let ki = pa; ki < pb; ki++) {
      const kk = keyframes[ki];
      const lbl = kk.sourceLabel || "";
      if (kk.kind === "vowel" || kk.vowelStart === "N" || lbl.includes(":nasal")) mCount++;
    }
    const tot = Math.max(1, mCount);
    let curM = 0;
    for (let ki = pa; ki < pb; ki++) {
      const kk = keyframes[ki];
      const lbl = kk.sourceLabel || "";
      const isCore = kk.kind === "vowel" || kk.vowelStart === "N" || lbl.includes(":nasal");
      kfMoraIdx[ki] = Math.min(curM, tot - 1);
      kfMoraTotal[ki] = tot;
      kfClauseKind[ki] = cKind;
      kfPhraseIdx[ki] = phraseCounter;
      if (isCore) curM++;
    }
    phraseCounter++;
  }

  const FAST_PARTICLES = new Set(["の", "に", "を", "て", "で", "と", "は", "が", "も"]);
  const frames = [];
  let endMs = 0;
  for (let ki = 0; ki < keyframes.length; ki++) {
    const k = keyframes[ki];
    const prevK = ki > 0 ? keyframes[ki - 1] : null;
    const startMs = endMs;
    const mIdx = kfMoraIdx[ki];
    const mTot = kfMoraTotal[ki];
    const cKind = kfClauseKind[ki];
    const pIdx = kfPhraseIdx[ki];
    const lbl = k.sourceLabel || "";
    const ch0 = lbl.length > 0 ? lbl[0] : "";
    const nasal = k.vowelStart === "N" || lbl.includes(":nasal");
    const vbar = k.vowelStart === "voicebar" || lbl.includes(":vbar");
    const isTap = k.kind === "tap" || lbl.includes(":tap");
    const glide = lbl.includes("glide");

    const isIntervocalicVbar = p.voice !== "boy" && vbar && prevK && prevK.kind === "vowel";
    const isHighAfterVoiceless =
      k.kind === "vowel" &&
      (k.vowelStart === "u" || k.vowelStart === "i") &&
      prevK &&
      (prevK.kind === "burst" || prevK.kind === "fric") &&
      (prevK.voicing ?? 0) < 0.25 &&
      k.dtMs >= 55;
    const isAfterTap =
      k.kind === "vowel" &&
      (k.vowelStart === "u" || k.vowelStart === "i") &&
      prevK &&
      (prevK.kind === "tap" || (prevK.sourceLabel || "").includes(":tap")) &&
      k.dtMs >= 55;

    const isBurikko = p.style === "burikko" && p.voice !== "boy";
    // Elastic conversational Japanese rhythm (bubbly, skipping 1980 idol tempo in burikko!)
    let posRate = 1.0;
    if (k.kind === "vowel" && mTot >= 3 && mIdx >= 0) {
      const isFinalMora = mIdx === mTot - 1;
      if (mIdx === 0) posRate = isBurikko ? 1.02 : 1.08;
      else if (isFinalMora && cKind === 2) posRate = isBurikko ? 1.36 : 1.30; // Period: playful bright ring
      else if (isFinalMora && cKind === 3) posRate = isBurikko ? 1.34 : 1.24; // Question: cheeky high curl
      else if (isFinalMora && cKind === 1) posRate = isBurikko ? 1.24 : 1.18; // Comma: bouncy lift
      else if (isFinalMora && isBurikko) posRate = 1.32;
      else if (mIdx > 0 && mIdx < mTot - 1 && FAST_PARTICLES.has(ch0)) posRate = isBurikko ? 0.76 : 0.84;
      else posRate = isBurikko ? 0.90 : 0.94;
    }

    // Real-demon organic timing (burikko uses snappier 46 ms idol closures, zero stately pauses!)
    const baseDt =
      k.kind === "closure"
        ? (isBurikko ? Math.max(46, Math.round(k.dtMs * 1.35)) : Math.max(72, Math.round(k.dtMs * 2.05)))
        : k.kind === "burst" && (k.voicing ?? 0) < 0.25
          ? (isBurikko ? Math.max(14, Math.round(k.dtMs * 1.15)) : Math.max(18, Math.round(k.dtMs * 1.45)))
          : isIntervocalicVbar
            ? Math.min(16, k.dtMs)
            : isHighAfterVoiceless
              ? Math.max(32, Math.round(k.dtMs * 0.54))
              : isAfterTap
                ? Math.max(40, Math.round(k.dtMs * 0.68))
                : k.dtMs;
    const effDtMs = k.kind === "vowel" ? Math.max(32, Math.round(baseDt * posRate)) : baseDt;
    endMs += effDtMs;

    const fStart = getFormants(k.vowelStart);
    const fEnd = getFormants(k.vowelEnd);
    const gStart = getGains(k.vowelStart);
    const gEnd = getGains(k.vowelEnd);
    const locus = inferLocus(k.airKey, lbl);

    const makeFrame = (u) => {
      const rawF0 = k.evalF0 ? k.evalF0(u) : mix(k.f0StartHz, k.f0EndHz, u);
      const tEase = nasal ? clamp((u - 0.72) * 3.5, 0, 1) : glide ? u : u * u * (3 - 2 * u);
      const shape = fStart.map((x, j) => mix(x, fEnd[j], tEase));
      const gains = gStart.map((x, j) => mix(x, gEnd[j], tEase));
      if (nasal && locus) {
        shape[1] = mix(locus[1], fEnd[1], tEase);
        shape[2] = mix(locus[2], fEnd[2], tEase);
      }
      return {
        k, u, mIdx, mTot, cKind, pIdx,
        isQuestion: cKind === 3,
        shape, gains, locus, nasal, vbar, isTap,
        f0: k.voicing > 0.1 && rawF0 > 50 ? rawF0 : 0,
        phrasePos: 0,
        releaseDb: 0,
        phraseWaveDb: 0,
        tailSoft: 0,
      };
    };

    const before = frames.length;
    while (frames.length * 10 + 5 < endMs) {
      const tMs = frames.length * 10 + 5;
      frames.push(makeFrame(clamp((tMs - startMs) / Math.max(1e-3, effDtMs), 0, 1)));
    }
    if (frames.length === before && (k.kind === "burst" || isTap || vbar || k.kind === "fric" || k.kind === "aspir")) {
      frames.push(makeFrame(0.5));
    }
  }

  const voicedF0s = frames.filter((x) => x.f0 > 0).map((x) => x.f0).sort((a, b) => a - b);
  if (!voicedF0s.length) throw new Error("demon_fs01_resolver: no voiced frames produced");
  const medianF0 = voicedF0s[voicedF0s.length >> 1];
  const isBurikko = p.style === "burikko" && p.voice !== "boy";
  const f0Exp = p.voice !== "boy" ? (isBurikko ? 0.96 : 0.82) * p.contrast : p.contrast;
  // Real demon 60s measured range: Q25=233 Hz .. Q90=367 Hz (burikko lifts floor to sparkling 288 Hz!)
  const f0Floor = p.voice !== "boy" ? (isBurikko ? 288 : 232) : 155;
  const f0Ceil = isBurikko ? 630 : 590;
  for (const fr of frames) {
    if (fr.f0 > 0) fr.f0 = clamp(p.pitch * Math.pow(fr.f0 / medianF0, f0Exp), f0Floor, f0Ceil);
  }

  const rng = makeRng(p.seed);
  const dp = [rng() * TWO_PI, rng() * TWO_PI];
  for (let a = 0, b; a < frames.length; a = b) {
    if (frames[a].k.kind === "silence") { b = a + 1; continue; }
    b = a + 1;
    while (b < frames.length && frames[b].k.kind !== "silence") b++;
    const lenF = b - a;
    const lenS = lenF / 100;
    const cKind = frames[a].cKind;
    const pIdx = frames[a].pIdx;
    const entryBoostSt = pIdx === 0 || (pIdx > 0 && a > 1 && frames[a - 1].cKind >= 2)
      ? (isBurikko ? 4.6 : 3.9)
      : (isBurikko ? 3.5 : 2.7);
    const tailDecayFrames = cKind === 2 ? (isBurikko ? 4.2 : 4.8) : cKind === 1 ? (isBurikko ? 2.8 : 2.6) : (isBurikko ? 3.6 : 3.2);

    for (let j = a; j < b; j++) {
      const fr = frames[j];
      const tSec = (j - a) / 100;
      const remF = b - 1 - j;
      const pos = lenF > 1 ? (j - a) / (lenF - 1) : 0;
      fr.phrasePos = pos;
      const tailWin = isBurikko ? 9 : 11;
      fr.tailSoft = remF < tailWin ? clamp(1 - remF / tailWin, 0, 1) * (isBurikko ? 0.55 : cKind === 2 ? 1.0 : 0.45) : 0;
      fr.releaseDb = -2.5 * Math.exp(-(j - a) / 0.8) - 19.0 * Math.exp(-remF / tailDecayFrames);
      fr.phraseWaveDb = 2.4 * Math.exp(-pos / 0.42) - (isBurikko ? 0.7 : 2.4) * Math.pow(pos, 1.15);
      if (fr.f0 > 0) {
        const declSt = -p.declination * clamp(tSec - 0.14 * lenS, -0.4, 1.2);
        const mPos = fr.mIdx >= 0 ? fr.mIdx + fr.u : 0;
        const prog = clamp(mPos / Math.max(1.5, fr.mTot - 0.5), 0, 1);
        const remM = Math.max(0, fr.mTot - mPos);
        let apSt = fr.mTot >= 3
          ? entryBoostSt * Math.exp(-mPos / 1.05) - (isBurikko ? 0.7 : 1.9) * prog
          : 2.2 * (1 - pos) - 0.4 * pos;
        if (isBurikko) {
          // 1980 Seiko-chan trademark #1: snappy 35 ms cheeky onset scoop ("お↗はよっ♪")
          apSt -= 1.6 * Math.exp(-tSec / 0.035);
          // 1980 Seiko-chan trademark #2: bubbly per-mora idol bounce (skipping TV-idol energy!)
          if (fr.mIdx >= 0 && remM >= 1.15) {
            apSt += 0.85 * Math.sin(Math.PI * fr.u) * (fr.mIdx % 2 === 1 ? 1.0 : -0.35);
          }
          // 1980 Seiko-chan trademark #3: cheeky UPWARD-FLICKED burikko tail (no polite Taisho bow!)
          if (remM < 1.15) {
            const uTail = clamp(1 - remM / 1.15, 0, 1);
            if (cKind === 3) apSt += 6.2 * Math.pow(uTail, 1.15);                       // Question: sparkling high flick!
            else if (cKind === 1) apSt += 4.2 * Math.pow(uTail, 1.1);                   // Comma: cheeky upward lilt!
            else apSt += 3.6 * Math.pow(uTail, 1.18);                                   // Period/short: stays bright & playfully UP!
            // Subtle 6.2 Hz "chirimen" idol sparkle-flutter ONLY on the final 120 ms of the tail
            if (remF < 12 && uTail > 0.35) {
              const vibEnv = clamp((uTail - 0.35) / 0.4, 0, 1);
              apSt += 0.28 * vibEnv * Math.sin(TWO_PI * 6.2 * tSec);
            }
          }
        } else if (p.voice !== "boy" && remM < 1.15) {
          const uTail = Math.pow(1 - remM / 1.15, 1.35);
          if (cKind === 3) apSt += 4.6 * uTail;
          else if (cKind === 1) apSt += 2.2 * uTail;
          else if (cKind === 2) apSt -= 1.2 * uTail;
          else apSt += 1.6 * uTail;
        } else if (remM < 1.1 && fr.isQuestion) {
          apSt += 2.4 * Math.pow(1 - remM / 1.1, 1.4);
        }
        const driftSt = 0.05 * Math.sin(TWO_PI * 1.45 * tSec + dp[0]) + 0.03 * Math.sin(TWO_PI * 2.55 * tSec + dp[1]);
        fr.f0 = clamp(fr.f0 * Math.pow(2, (declSt + 0.96 * apSt + driftSt) / 12), f0Floor, f0Ceil);
      }
    }
  }
  return frames;
}

/**
 * Evaluate demon's vocal-tract transfer gain (dB) at any continuous frequency `h` Hz
 * (zero ERB quantization — evaluated at exact atom frequency!).
 */
function evalTractDb(h, f0, formants, gains, lipR, nasal, vbar, isTap, voicing, adduction, isBoy, isBurikko = false) {
  const [F1, F2, F3, F4] = formants;
  const [G1, G2, G3] = gains;
  const r = h / Math.max(80, f0);
  const oct = Math.log2(Math.max(1.0, r));

  // Real demon's "abnormal cuteness" resonance anatomy (measured on 30s demon_ref_48k + real_kurikuri):
  //   1) Creamy, pure 550-750 Hz H2 sweet bell (-18.2 dB)
  //   2) Deep -20 dB nasal-coupled anti-resonance @ 900-1300 Hz (kills boxy/honky/adult midrange!)
  //   3) Melting 2500-3000 Hz fairy-bell ring (centered @ 2720 Hz, soft above 3.1 kHz) + 5.3 kHz silk halo
  // In `burikko` mode: shift from wispy Taisho porcelain to gleaming 1980 Seiko-chan candy-voice twang!
  const tilt = (isBoy ? -9.8 : isBurikko ? -7.4 : -10.4) + 1.8 * (adduction - 0.55);
  const soft = clamp((0.72 - adduction) / 0.54, 0, 1);
  const h1Boost = (isBoy ? 1.5 : isBurikko ? 1.6 : 3.4 + 0.6 * soft) * bell(r, 1.0, 0.34);
  const chestCut = !isBoy ? (isBurikko ? -5.0 : -4.0) * bell(h, 415, 85) : 0;
  const h2Sweet  = (isBoy ? 4.8 : isBurikko ? 6.2 : 7.6 - 0.3 * soft) * bell(h, 635, 145);
  const honkZero = !isBoy ? (isBurikko ? -1.5 : -5.8) * bell(h, 1110, 220) : 0;
  const candyTwang = isBurikko ? 5.5 * bell(h, 1850, 380) + 4.0 * bell(h, 3250, 460) : 0;
  const maskRing = !isBoy ? (isBurikko ? 9.5 : 11.2) * (1 - (isBurikko ? 0.35 : 0.65) * lipR) * bell(h, 2740, 400) : 2.8 * bell(h, 1760, 340);
  const harshTrim = !isBoy ? (isBurikko ? -1.0 : -2.8) * bell(h, 3400, 340) : 0;
  const silkBell = !isBoy ? 11.8 * (1 - (isBurikko ? 0.55 : 0.88) * lipR) * bell(h, 5400, 560) : 0;

  // Clear, petite vocal-tract poles
  const bw1 = 68 + 0.042 * F1;
  const bw2 = 96 + 0.042 * F2;
  const bw3 = 140 + 0.042 * F3;
  const bw4 = 215;
  const effG1 = isBoy ? G1 : 4.2 + 0.30 * (G1 - 6.5);
  const p1 = effG1 * bell(h, F1, bw1);
  const p2 = G2 * (isBoy ? 0.68 : isBurikko ? 0.72 : 0.62) * bell(h, F2, bw2);
  const p3 = G3 * (isBoy ? 0.44 : isBurikko ? 0.64 : 0.54) * bell(h, F3, bw3);
  const p4 = (isBoy ? 1.2 : 4.0) * bell(h, F4, bw4);

  // Rounded vowel (/o/ in の・こ) deep pillowy carve > 1.7 kHz (lighter in burikko so /o/ stays grinning!)
  const roundCut = !isBoy ? (isBurikko ? -15.0 : -32.0) * Math.pow(lipR, 0.68) * clamp((h - 1650) / 1000, 0, 1) : 0;
  // Piriform fossa zero @ 7.25 kHz + ceiling
  const piriform = !isBoy ? -20.0 * bell(h, 7250, 620) : 0;
  const hiRoll = -24.0 * clamp((h - 6200) / 1800, 0, 1);

  const vClamped = clamp(voicing ?? 0.96, 0.08, 1.0);
  const vBase = vClamped < 0.9 ? 20 * Math.log10(vClamped / 0.96) : 0;
  const nTerm = nasal ? -12.0 * bell(h, 1280, 340) - 20.0 * clamp((h - 1400) / 1200, 0, 1) : 0;
  const vbTerm = vbar ? (isBoy ? -16.0 * clamp((h - 480) / 700, 0, 1) : -4.5 * clamp((h - 1600) / 1400, 0, 1)) : 0;
  const tTerm = isTap ? -18.0 * clamp((h - 450) / 750, 0, 1) : 0;

  return -8.5 + tilt * oct + h1Boost + chestCut + h2Sweet + honkZero + candyTwang + maskRing + harshTrim + silkBell +
    p1 + p2 + p3 + p4 + roundCut + piriform + hiRoll + vBase + nTerm + vbTerm + tTerm;
}

/**
 * Compile Japanese text directly into a standard 52 B/10ms FS01 binary for `demon`.
 */
export function resolveDemonFs01(text, options = {}) {
  const p = normalizeOptions(options);
  const track = buildFramePlan(text, p);
  const n = track.length;
  const isBoy = p.voice === "boy";
  const rng = makeRng(p.seed ^ 0x9e3779b9);

  // Continuous phase, amplitude & formant-slot trackers (ZERO 10ms atom-teleporting or flicker!)
  const MAX_H = 28;
  const phases = new Float64Array(MAX_H + 1);
  const prevFreqs = new Float64Array(MAX_H + 1);
  const smoothMag = new Float64Array(MAX_H + 1);
  let lastKF2 = 0, lastKF3 = 0, lastKF4 = 0, lastKSilk = 0;
  let sidePhL = rng() * TWO_PI, sidePhR = rng() * TWO_PI;
  let prevSideL = 0, prevSideR = 0;
  // Glottal-closure coherent phase initialization for low harmonics (human vocal-cord cohesion, not disconnected organ sines!)
  const phi0 = rng() * TWO_PI;
  for (let k = 1; k <= MAX_H; k++) {
    phases[k] = k <= 6
      ? (k * phi0 - 0.22 * (k - 1) * (k - 1) + 0.15 * (rng() * 2 - 1)) % TWO_PI
      : rng() * TWO_PI;
  }

  const wp = Array.from({ length: 6 }, () => rng() * TWO_PI);
  let adduction = 0.55;

  const isVoiced = (idx) => idx >= 0 && idx < n && track[idx].f0 > 0;
  const nextVowelF1 = new Float64Array(n).fill(520);
  const nextVowelF2 = new Float64Array(n).fill(2100);
  const nextVowelF3 = new Float64Array(n).fill(3100);
  const nextVowelLipR = new Float64Array(n).fill(0);
  let lastF1 = 520, lastF2 = 2100, lastF3 = 3100, lastLipR = 0;
  for (let i = n - 1; i >= 0; i--) {
    nextVowelF1[i] = lastF1;
    nextVowelF2[i] = lastF2;
    nextVowelF3[i] = lastF3;
    nextVowelLipR[i] = lastLipR;
    if (track[i].f0 > 0 && !track[i].vbar) {
      const f1 = track[i].shape[0];
      const f2 = track[i].shape[1];
      const f3 = track[i].shape[2];
      lastF1 = f1;
      lastF2 = f2;
      lastF3 = f3;
      lastLipR = (1 - clamp((f1 - 320) / 680, 0, 1)) * (1 - clamp((f2 - 1100) / 2050, 0, 1));
    }
  }

  // Track previous vowel formants for smooth carryover coarticulation (living tongue motion!)
  const prevVowelF2 = new Float64Array(n).fill(2100);
  let pF2 = 2100;
  for (let i = 0; i < n; i++) {
    prevVowelF2[i] = pF2;
    if (track[i].f0 > 0 && !track[i].vbar && !track[i].isTap) pF2 = track[i].shape[1];
  }

  const voicedDistL = new Int32Array(n);
  const voicedDistR = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    voicedDistL[i] = isVoiced(i) ? (i > 0 && isVoiced(i - 1) ? voicedDistL[i - 1] + 1 : 0) : -1;
  }
  for (let i = n - 1; i >= 0; i--) {
    voicedDistR[i] = isVoiced(i) ? (i < n - 1 && isVoiced(i + 1) ? voicedDistR[i + 1] + 1 : 0) : -1;
  }

  const rows = new Array(n);
  const dt = FS01_HOP / FS01_SR; // 0.01 s

  for (let i = 0; i < n; i++) {
    const fr = track[i];
    const tSec = i * dt;
    const wA = Math.sin(TWO_PI * 1.45 * tSec + wp[0]) * 0.6 + Math.sin(TWO_PI * 2.8 * tSec + wp[1]) * 0.4;
    const wB = Math.sin(TWO_PI * 1.95 * tSec + wp[2]) * 0.6 + Math.sin(TWO_PI * 3.7 * tSec + wp[3]) * 0.4;
    const wC = Math.sin(TWO_PI * 2.35 * tSec + wp[4]) * 0.6 + Math.sin(TWO_PI * 4.4 * tSec + wp[5]) * 0.4;

    if (fr.k.kind === "silence" || fr.k.kind === "closure") {
      prevFreqs.fill(0);
      smoothMag.fill(0);
      prevSideL = 0;
      prevSideR = 0;
      rows[i] = { atoms: [], resLevels: new Float64Array(FS01_RES_BANDS) };
      continue;
    }

    const isBurikko = p.style === "burikko" && !isBoy;
    const vScale = isBoy ? 0.80 : isBurikko ? 1.13 : 1.04;
    const formants = [
      fr.shape[0] * (isBoy ? 0.84 : isBurikko ? 1.11 : 1.02) + 3 * wA,
      fr.shape[1] * vScale + 7 * wB,
      fr.shape[2] * (isBoy ? 0.86 : isBurikko ? 1.11 : 1.035) + 11 * wC,
      fr.shape[3] * (isBoy ? 0.88 : isBurikko ? 1.07 : 1.02),
    ];
    if (fr.f0 > 0 && !fr.nasal && !fr.vbar && !fr.isTap) {
      // Carryover coarticulation from previous consonant locus or vowel
      const prevC = i > 0 && (track[i - 1].f0 === 0 || track[i - 1].nasal || track[i - 1].isTap) ? track[i - 1] : null;
      if (prevC && prevC.locus) {
        const w = 0.52 * Math.exp(-fr.u * 4.2);
        formants[0] = mix(formants[0], prevC.locus[0], w);
        formants[1] = mix(formants[1], prevC.locus[1] * vScale, w);
        formants[2] = mix(formants[2], prevC.locus[2] * (isBoy ? 0.86 : 1.035), w * 0.72);
      } else if (fr.u < 0.35) {
        const wPrev = 0.28 * (1 - fr.u / 0.35);
        formants[1] = mix(formants[1], prevVowelF2[i] * vScale, wPrev);
      }
      // Anticipatory coarticulation toward next vowel (living tongue glide, e.g. り->の F2 sweep!)
      if (fr.u > 0.62) {
        const wNext = 0.30 * Math.pow((fr.u - 0.62) / 0.38, 1.4);
        formants[0] = mix(formants[0], nextVowelF1[i] * (isBoy ? 0.84 : 1.02), wNext * 0.6);
        formants[1] = mix(formants[1], nextVowelF2[i] * vScale, wNext);
      }
    }

    const jawOpen = clamp((formants[0] - 320) / 680, 0, 1);
    const tongueFront = clamp((formants[1] - 1100) / 2050, 0, 1);
    const lipR = (1 - jawOpen) * (1 - tongueFront);

    const isVowel = fr.k.kind === "vowel";
    const isHighV = isVowel && (fr.k.vowelStart === "u" || fr.k.vowelStart === "i");
    const afterUnv = i > 0 && track[i - 1].f0 === 0 && track[i - 1].k.kind !== "silence";
    const dropletDb = isHighV ? -2.4 * Math.pow(Math.abs(fr.u - 0.38) / 0.62, 1.55) : 0;
    const sonorityDb = isVowel
      ? 1.0 * (jawOpen - 0.42) - (isHighV ? (afterUnv ? 4.2 : 2.2) : 0) - (fr.isTap ? 2.6 : 0) + dropletDb
      : 0;
    const gentleDeclineDb = !isBoy ? (isBurikko ? -1.8 : -4.2) * Math.pow(clamp((fr.phrasePos - 0.16) / 0.84, 0, 1), 1.1) : 0;
    // Snappy, healthy youthful onset (eliminates sluggish/anemic entry!)
    const riseDb = isVoiced(i - 1) ? 0 : (isBurikko ? -1.2 : -2.2);
    const preClosureFadeDb =
      voicedDistR[i] >= 0 && voicedDistR[i] <= 2
        ? -5.5 * Math.pow(1 - voicedDistR[i] / 2.5, 1.5)
        : 0;

    const edgeIn = voicedDistL[i] >= 0 ? clamp((voicedDistL[i] + 0.5) / 1.5, 0, 1) : 0;
    const edgeOut = voicedDistR[i] >= 0 ? clamp((voicedDistR[i] + 0.5) / 2.2, 0, 1) : 0;
    const hiArchDb = -5.5 * (1 - edgeIn * edgeOut);

    // Calibrated to real demon RMS (-34.7 dBFS) & B0 atom (-31.4 dB)
    const levelDb = -21.8 + clamp(fr.k.gainDb, -14, 3) + sonorityDb + fr.releaseDb + fr.phraseWaveDb + gentleDeclineDb + riseDb + preClosureFadeDb;
    const loudNorm = clamp((levelDb + 38) / 16, 0, 1);
    const targetAdd = fr.f0 > 0
      ? clamp((isBurikko ? 0.48 : 0.32) + 0.54 * loudNorm + 0.08 * jawOpen - (fr.nasal ? 0.12 : 0) - 0.22 * (fr.tailSoft || 0), isBurikko ? 0.38 : 0.18, isBurikko ? 0.94 : 0.88)
      : 0.24;
    adduction += 0.85 * (targetAdd - adduction);

    // 1) Crystal-Clear, Rock-Steady 10-Atom Harmonic Bank (healthy youthful tension, ZERO Kishida-Kyoko wobble!)
    const atoms = [];
    const resPow = new Float64Array(FS01_RES_BANDS);

    if (fr.f0 > 0) {
      const f0 = fr.f0 * Math.pow(2, (0.02 * wA + 0.01 * wC) / 12);
      const maxK = Math.min(MAX_H, Math.floor(6350 / Math.max(80, f0)));
      const hFreq = new Float64Array(MAX_H + 1);
      const hMag = new Float64Array(MAX_H + 1);

      for (let k = 1; k <= maxK; k++) {
        const detune = k <= 3 ? 1.0 : 1.0 + (0.0003 * Math.min(k - 3, 10)) * Math.sin(TWO_PI * (1.0 * tSec + 0.37 * k) + wp[3]);
        const h = Math.round(f0 * k * detune * 4) * 0.25;
        const hPrev = prevFreqs[k] > 0 ? prevFreqs[k] : h;
        phases[k] = (phases[k] + TWO_PI * 0.5 * (hPrev + h) * dt) % TWO_PI;
        prevFreqs[k] = h;
        hFreq[k] = h;

        const hiFeather = h > 2400 ? hiArchDb * clamp((h - 2400) / 2800, 0, 1) : 0;
        const db = levelDb + hiFeather + evalTractDb(h, f0, formants, fr.gains, lipR, fr.nasal, fr.vbar, fr.isTap, fr.k.voicing, adduction, isBoy, isBurikko);
        const shimmer = k >= 5 ? 0.25 * Math.sin(TWO_PI * (1.4 * tSec + 0.55 * k) + wp[2]) : 0;
        const targetM = dbToLin(db + shimmer);
        // Snappy, elastic amplitude tracking (no frail sluggish swell!)
        smoothMag[k] = smoothMag[k] > 0 ? 0.16 * smoothMag[k] + 0.84 * targetM : targetM;
        hMag[k] = smoothMag[k];
      }
      for (let k = maxK + 1; k <= MAX_H; k++) {
        prevFreqs[k] = 0;
        smoothMag[k] = 0;
      }

      const trackSlot = (targetHz, prevK, lo, hi) => {
        const exact = targetHz / f0;
        if (prevK >= lo && prevK <= hi && Math.abs(exact - prevK) < 0.65) return prevK;
        return clamp(Math.round(exact), lo, hi);
      };
      const picked = new Uint8Array(MAX_H + 1);
      const slotList = [];
      const addK = (k) => {
        if (k >= 1 && k <= maxK && !picked[k] && slotList.length < FS01_ATOMS) {
          picked[k] = 1;
          slotList.push(k);
        }
      };
      // Contiguous H1..H7 core (0.3-2.2 kHz ZERO missing-harmonic gap!) + F2/F3/5.3k tracked bridge = seamless fusion!
      addK(1); addK(2); addK(3); addK(4); addK(5); addK(6); addK(7);
      lastKF2 = trackSlot(formants[1], lastKF2, 8, maxK);
      addK(lastKF2);
      lastKF3 = trackSlot(formants[2], lastKF3, 8, maxK);
      addK(lastKF3);
      lastKSilk = trackSlot(5350, lastKSilk, 12, maxK);
      addK(lastKSilk);
      for (let k = 8; k <= maxK && slotList.length < FS01_ATOMS; k++) addK(k);

      for (const k of slotList) {
        atoms.push({ freqHz: hFreq[k], mag: hMag[k], phaseRad: phases[k] });
      }
      // Minimal unselected-partial spill (0.02 — NEVER turn voice harmonics into 2-3.7 kHz phone-line static!)
      for (let k = 1; k <= maxK; k++) {
        if (picked[k]) continue;
        const h = hFreq[k];
        const m = hMag[k];
        for (let b = 0; b < FS01_RES_BANDS; b++) {
          if (h >= FS01_RES_EDGES[b] && h < FS01_RES_EDGES[b + 1]) {
            resPow[b] += 0.02 * m * m;
            break;
          }
        }
      }

      // 2) Enveloping Breath Cushion (包容力・一体化):
      // Wrap the entire voice from 200 Hz to 12 kHz in REAL demon's continuous warm breath cushion:
      //   - Warm 0.2-1.5 kHz pillowy base (-64..-66 dB, including の・こ!) so upper air NEVER floats detached
      //   - Clean 2.0-3.7 kHz telephone band (-68..-69 dB, zero static)
      //   - Silky 5.3 kHz halo (-65 dB), 7.25 kHz piriform canyon (-80 dB), fused 9-12 kHz sheen (-71 dB)
      const breathCouplingDb = -5.5 + 3.0 * (0.65 - adduction);
      const cloudLift = isHighV ? 4.5 : 2.5 * tongueFront;
      for (let b = 0; b < FS01_RES_BANDS; b++) {
        const fc = Math.sqrt(FS01_RES_EDGES[b] * FS01_RES_EDGES[b + 1]);
        const tractDb = evalTractDb(fc, f0, formants, fr.gains, lipR, fr.nasal, fr.vbar, fr.isTap, fr.k.voicing, adduction, isBoy, isBurikko);
        let aspWeightDb = 0;
        if (fc < 1450) {
          // Warm enveloping low-band cushion (matches REAL demon B0-B4 = -64..-66 dB!)
          aspWeightDb = -25.0 + 11.5 * clamp((fc - 240) / 1200, 0, 1);
        } else if (fc < 3700) {
          // Stay clean in 2-3.7 kHz phone band while bridging smoothly from low cushion -> silk
          aspWeightDb = -15.5 + 5.5 * clamp((fc - 1450) / 2250, 0, 1);
        } else if (fc < 6600) {
          aspWeightDb = -1.5 + 9.0 * clamp((fc - 3700) / 2200, 0, 1);
        } else if (fc < 8800) {
          aspWeightDb = 11.0;
        } else {
          aspWeightDb = 43.0 + cloudLift;
        }

        const hiFeather = fc > 2400 ? hiArchDb * 0.75 : 0;
        let rDb = levelDb + hiFeather + tractDb + breathCouplingDb + aspWeightDb;
        // On rounded /o/ (の・こ): preserve warm <1.8 kHz cushion, carve >2 kHz dark!
        if (!isBoy && fc >= 1950) {
          rDb -= 8.0 * Math.pow(lipR, 0.72);
        }
        const amp = dbToLin(rDb);
        resPow[b] += amp * amp;
      }

      // Alveolar tap (/r/) nimble breathy release sparkle
      if (fr.isTap && fr.u > 0.45 && atoms.length <= FS01_ATOMS - 1) {
        const tapAmp = dbToLin(levelDb - 26.0);
        const fTap = clamp(nextVowelF2[i] * 0.96, 2200, 3100);
        atoms.push({ freqHz: fTap, mag: tapAmp, phaseRad: rng() * TWO_PI });
      }
    } else {
      prevFreqs.fill(0);
      smoothMag.fill(0);
      prevSideL = 0;
      prevSideR = 0;
    }

    // 3) Unvoiced / Breathy Consonants (softly nestled inside the enveloping voice — no harsh magenta bars!)
    const isNoise = fr.k.kind === "fric" || fr.k.kind === "burst" || fr.k.kind === "aspir" || fr.k.kind === "breath_in";
    if (isNoise) {
      const airKey = (fr.k.airKey || "").toLowerCase();
      const isBurst = fr.k.kind === "burst";
      const nextF1 = nextVowelF1[i];
      const nextF2 = nextVowelF2[i];
      const nextLip = nextVowelLipR[i];
      const env = isBurst
        ? 20 * Math.log10(0.45 + 0.55 * Math.sin(Math.PI * clamp(fr.u, 0.12, 0.88))) - 3.0 * fr.u
        : 20 * Math.log10(0.32 + 0.68 * Math.sin(Math.PI * clamp(fr.u, 0.10, 0.90)));
      let centerHz = 3600;
      let widthHz = 1800;
      let cLvl = -54.0;
      if (airKey === "s" || airKey === "ts") { centerHz = 7200; widthHz = 2200; cLvl = -52.0; }
      else if (airKey === "sh" || airKey === "ch") { centerHz = 4400; widthHz = 1900; cLvl = -52.5; }
      else if (airKey.startsWith("k")) {
        centerHz = mix(clamp(nextF2 * 0.88, 1750, 2900), 780, clamp(nextLip * 1.15, 0, 1));
        widthHz = mix(3000, 900, clamp(nextLip * 1.1, 0, 1));
        cLvl = isBurst ? -54.2 : -56.5; // Softer, rounder /k/ nestled into the breath cushion
      }
      else if (airKey === "t") { centerHz = 5200; widthHz = 2400; cLvl = isBurst ? -54.0 : -56.5; }
      else if (airKey === "p" || airKey === "f") { centerHz = 1800; widthHz = 1600; cLvl = -57.0; }
      else if (airKey === "h" || airKey === "hy") { centerHz = clamp(nextF2 * 1.05, 1800, 3600); widthHz = 2000; cLvl = -56.5; }

      for (let b = 0; b < FS01_RES_BANDS; b++) {
        const fc = Math.sqrt(FS01_RES_EDGES[b] * FS01_RES_EDGES[b + 1]);
        const shape = -5.5 * Math.pow((fc - centerHz) / (widthHz + 1600), 2);
        const pDip = fc >= 6600 && fc < 8800 && airKey !== "s" ? -6.5 : 0;
        let roundConsCut = 0;
        if (!isBoy && airKey !== "s" && airKey !== "sh" && nextLip > 0.35 && fc > 1800) {
          const isSilkDot = fc >= 4900 && fc < 6600;
          roundConsCut = (isSilkDot ? -14.0 : -28.0) * clamp((nextLip - 0.30) / 0.45, 0, 1);
        }
        const cDb = cLvl + shape + env + pDip + roundConsCut + fr.phraseWaveDb * 0.6 + gentleDeclineDb * 0.7;
        const amp = dbToLin(cDb);
        resPow[b] += amp * amp;
      }
      if (isBurst) {
        const popAmp = dbToLin(cLvl + env + 1.0);
        const fLow = clamp(nextF1 * 1.15, 460, 780);
        atoms.push({ freqHz: fLow, mag: popAmp * 0.95, phaseRad: rng() * TWO_PI });
        atoms.push({ freqHz: fLow + 85, mag: popAmp * 0.80, phaseRad: rng() * TWO_PI });
        atoms.push({ freqHz: centerHz, mag: popAmp * 0.85, phaseRad: rng() * TWO_PI });
        atoms.push({ freqHz: centerHz + 75, mag: popAmp * 0.70, phaseRad: rng() * TWO_PI });
      }
    }

    const resLevels = new Float64Array(FS01_RES_BANDS);
    for (let b = 0; b < FS01_RES_BANDS; b++) resLevels[b] = Math.sqrt(resPow[b]);
    rows[i] = { atoms, resLevels };
  }

  // Misty enveloping edge wrapping on the breath cushion (feathers vertical onset/offset edges into warm mist!)
  const origRes = rows.map((r) => Float64Array.from(r.resLevels));
  for (let i = 1; i < n - 1; i++) {
    if (track[i].k.kind === "silence") continue;
    for (let b = 0; b < FS01_RES_BANDS; b++) {
      // Soften closure-adjacent & syllable-boundary edges gently without smearing sharp sibilants
      rows[i].resLevels[b] = 0.22 * origRes[i - 1][b] + 0.56 * origRes[i][b] + 0.22 * origRes[i + 1][b];
    }
  }

  // Add 8 silent tail rows (80 ms) for clean OLA release
  for (let t = 0; t < 8; t++) {
    rows.push({ atoms: [], resLevels: new Float64Array(FS01_RES_BANDS) });
  }

  const fs01 = buildFs01Bytes(rows, rows.length * FS01_HOP);
  return {
    fs01,
    rows: rows.length,
    durationSec: (rows.length * FS01_HOP) / FS01_SR,
    sampleRate: FS01_SR,
    params: p,
  };
}

function encodeWavInt16(samples, sr) {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const v = clamp(samples[i], -1, 1);
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf;
}

/**
 * Decode standard 52 B/10ms FS01 bytes directly with untouched `decodeFs01` (48 kHz).
 */
export function renderDemonFs01(fs01Bytes, options = {}) {
  const dec = decodeFs01(fs01Bytes, {
    residualScale: options.residualScale ?? DEMON_FS01_DEFAULTS.residualScale,
    seed: options.seed ?? DEMON_FS01_DEFAULTS.seed,
  });
  const pcm = dec.samples || dec.pcm || dec;
  // Normalize gently to comfortable speech peak (-6 dBFS max, never clips)
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    const a = Math.abs(pcm[i]);
    if (a > peak) peak = a;
  }
  if (peak > 0.55) {
    const g = 0.55 / peak;
    for (let i = 0; i < pcm.length; i++) pcm[i] *= g;
  }
  return { pcm, sr: FS01_SR, wav: encodeWavInt16(pcm, FS01_SR) };
}

/**
 * End-to-end Japanese text -> standard 52 B/10ms FS01 -> 48 kHz PCM + WAV.
 */
export function synthesizeDemonFs01(text, options = {}) {
  const res = resolveDemonFs01(text, options);
  const ren = renderDemonFs01(res.fs01, res.params);
  return { ...res, ...ren };
}
