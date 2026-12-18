/**
 * neon/demon/demon_resolver.mjs — Neon Demon Voice Resolver v1.0
 *
 * 100% clean-room pure JavaScript, zero dependencies, 0 KB neural weights, 0 KB recorded audio.
 * Emits standard KOE1 v2 (52 B / 10 ms, 24 kHz) playable by any KOE1 renderer, plus a dedicated
 * 48 kHz / 24 kHz renderer (`renderDemon`) and one-shot synthesizer (`synthesizeDemon`).
 *
 * Acoustic target: `demon` reference fingerprint (116.80 s, 48 kHz):
 *   - Round, pure fundamental: H1-H2 ~ 12.2 dB, LF Rd ~ 0.91, overall tilt ~ -10.4 dB/oct
 *   - Clean core, silk high band: HNR_0-1.5k ~ 18.7 dB, xover_0.5 ~ 1.9 kHz, HNR_4-8k ~ -5.8 dB
 *   - Same-mouth coupled breath: 12-ERB air tracks live vocal-tract shape with zero-lag envelope lock
 *   - Gentle legato rhythm & expressive phrase arc: F0 ~ 293 Hz, soft 25-30 ms onset ramps, zero clicks
 */

import { compileKoeScript } from "../../concepts/koe-script/src/koe_script.mjs";
import {
  KOE_VERSION,
  HEADER_BYTES,
  FRAME_BYTES,
  N_VOICED_ERB,
  N_LOW_PHASE,
  N_AIR_ERB,
  VOICED_HZ_GRID,
  AIR_HZ_GRID,
  hzToErb,
  parseKoeBytes,
  renderKoeToWav,
} from "../../concepts/koe-script/src/koe_codec.mjs";
import { encodeRiffWav16 } from "../../concepts/koe-script/src/wav_io.mjs";

const DB_FLOOR = -95.0;
const DB_STEP = 0.5;
const TWO_PI = 2.0 * Math.PI;

export const DEMON_DEFAULTS = Object.freeze({
  voice: "girl",         // 'girl' (sweet intimate cute demon) or 'boy' (boyish demon — Rin & Len split!)
  pitch: 294.0,          // Median F0 (Hz): 294 Hz sweet 'girl' (exact real demon median), 248 Hz 'boy'
  mora: 146,             // Base mora duration (ms): matched to real demon's relaxed speaking pace (~140 ms/mora)
  contrast: 1.24,        // Expressive affectionate demon pitch contour contrast (1.12 for 'boy')
  breath: 1.2,           // Relative breath offset (dB): pillowy soft close-mic warmth for 'girl' (-0.5 for 'boy')
  declination: 0.95,     // Natural phrase declination
  tilt: -8.2,            // Clear, lively glottal slope (dB/oct) — eliminates slack/ghostly mumble
  silkShelfDb: 4.8,      // 3.5-5.5 kHz clear gloss shelf (dB)
  jawLagMs: 4.0,         // Jaw articulator lag (ms)
  tongueLeadMs: 3.0,     // Tongue articulator anticipation (ms)
  lipLeadMs: 10.0,       // Lip rounding anticipation (ms)
  roomFloor: true,       // Subtle ~-50 dB room-air floor in pauses (false -> digital silence)
  seed: 20261217,        // Deterministic PRNG seed
});

// 5-formant vowel & sonorant targets [F1, F2, F3, F4, F5] (Hz) + per-vowel [G1, G2, G3] (dB)
// True female/cute-girl Japanese vocal tract (F3 = 3050-3520 Hz, F4 = 4220-4480 Hz — eliminates boyish 2400 Hz F3!)
const VOWEL_FORMANTS = Object.freeze({
  a:        [850, 1520, 3050, 4200, 5050],
  i:        [335, 2580, 3380, 4350, 5150],
  u:        [375, 1650, 2950, 4120, 5000],
  e:        [575, 2280, 3120, 4250, 5100],
  o:        [520, 1080, 2980, 4140, 5020],
  N:        [300, 1320, 2880, 4080, 4950],
  w:        [340,  900, 2840, 4050, 4920],
  y:        [330, 2640, 3420, 4380, 5180],
  voicebar: [235, 1180, 2760, 3980, 4850],
});

const VOWEL_GAINS = Object.freeze({
  a:        [14.5, 13.5,  8.0],
  i:        [ 6.2, 15.0, 10.0],
  u:        [ 6.5, 11.8,  7.2],
  e:        [13.0, 14.5,  9.5],
  o:        [13.8, 12.5,  6.8],
  N:        [ 9.5,  4.0,  4.5],
  w:        [ 8.5, 11.5,  5.0],
  y:        [ 8.5, 15.5, 10.5],
  voicebar: [ 8.0, -6.0, -8.0],
});

// Consonant place-of-articulation loci [F1_locus, F2_locus, F3_locus] calibrated to true female vocal tract
const CONS_LOCI = Object.freeze({
  p:  [280,  940, 2920],
  b:  [280,  940, 2920],
  m:  [290, 1040, 2960],
  t:  [300, 2120, 3240],
  d:  [300, 2120, 3240],
  n:  [300, 2080, 3220],
  r:  [320, 1980, 3120],
  s:  [310, 2160, 3280],
  z:  [310, 2160, 3280],
  sh: [310, 2640, 3480],
  j:  [310, 2640, 3480],
  ch: [310, 2640, 3480],
  k:  [310, 1880, 3020],
  g:  [310, 1880, 3020],
  h:  [460, 1780, 3260],
  f:  [300, 1080, 2980],
});

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const mix = (a, b, u) => a + (b - a) * u;
const bell = (x, c, w) => Math.exp(-0.5 * ((x - c) / w) ** 2);
const erbBell = (erbH, cHz, wErb) => {
  const d = (erbH - hzToErb(cHz)) / Math.max(0.25, wErb);
  return Math.exp(-0.5 * d * d);
};
const dbToQ = (db) => clamp(Math.round((db - DB_FLOOR) / DB_STEP), 0, 255);
const wrapPi = (a) => {
  let x = (a + Math.PI) % TWO_PI;
  if (x < 0) x += TWO_PI;
  return x - Math.PI;
};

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

function getVowelGains(v) {
  return VOWEL_GAINS[v] || VOWEL_GAINS.a;
}

// Map leading Japanese kana to consonant place of articulation for CV/VC transitions
const KANA_CONS_MAP = Object.freeze({
  // Bilabial (p, b, m, f)
  ぱ: "p", ぴ: "p", ぷ: "p", ぺ: "p", ぽ: "p",
  ば: "b", び: "b", ぶ: "b", べ: "b", ぼ: "b",
  ま: "m", み: "m", む: "m", め: "m", も: "m",
  ふ: "f",
  // Alveolar (t, d, n, r, s, z)
  た: "t", て: "t", と: "t", つ: "t",
  だ: "d", で: "d", ど: "d", づ: "z",
  な: "n", に: "n", ぬ: "n", ね: "n", の: "n",
  ら: "r", り: "r", る: "r", れ: "r", ろ: "r",
  さ: "s", す: "s", せ: "s", そ: "s",
  ざ: "z", ず: "z", ぜ: "z", ぞ: "z",
  // Alveolo-palatal (sh, ch, j)
  し: "sh", ち: "ch", じ: "j", ぢ: "j",
  // Velar (k, g)
  か: "k", き: "k", く: "k", け: "k", こ: "k",
  が: "g", ぎ: "g", ぐ: "g", げ: "g", ご: "g",
  // Glottal (h)
  は: "h", ひ: "sh", へ: "h", ほ: "h",
});

function inferConsonantPlace(airKey, sourceLabel) {
  const lbl = sourceLabel || "";
  if (lbl.length > 0 && KANA_CONS_MAP[lbl[0]]) {
    return CONS_LOCI[KANA_CONS_MAP[lbl[0]]];
  }
  const key = (airKey || "").toLowerCase();
  if (key && CONS_LOCI[key]) return CONS_LOCI[key];
  if (key.startsWith("ky") || key.startsWith("k")) return CONS_LOCI.k;
  if (key.startsWith("ts") || key.startsWith("t")) return CONS_LOCI.t;
  if (key.startsWith("ch") || key.startsWith("sh") || key.startsWith("hy")) return CONS_LOCI.sh;
  if (key.startsWith("py") || key.startsWith("p")) return CONS_LOCI.p;
  const low = lbl.toLowerCase();
  for (const c of ["sh", "ch", "m", "n", "r", "b", "d", "g", "z", "j", "p", "t", "k", "s", "h", "f"]) {
    if (low.includes(`_${c}`) || low.startsWith(`${c}_`)) return CONS_LOCI[c];
  }
  return null;
}

/**
 * Validate and normalize resolver options.
 */
function normalizeOptions(options = {}) {
  const voice = options.voice ?? DEMON_DEFAULTS.voice;
  if (voice !== "girl" && voice !== "boy") {
    throw new RangeError(`demon_resolver: invalid option 'voice' (${voice}), expected 'girl' or 'boy'`);
  }
  const baseDefaults = voice === "boy"
    ? { ...DEMON_DEFAULTS, voice: "boy", pitch: 248.0, mora: 146, contrast: 1.12, breath: -0.5 }
    : DEMON_DEFAULTS;
  const p = { ...baseDefaults, ...options, voice };
  const checks = [
    ["pitch", 180, 420],
    ["mora", 85, 220],
    ["contrast", 0.2, 1.8],
    ["breath", -12, 9],
    ["declination", 0, 5],
    ["tilt", -16, -4],
    ["silkShelfDb", -6, 12],
    ["jawLagMs", 0, 20],
    ["tongueLeadMs", 0, 15],
    ["lipLeadMs", 0, 30],
  ];
  for (const [key, lo, hi] of checks) {
    if (!Number.isFinite(p[key]) || p[key] < lo || p[key] > hi) {
      throw new RangeError(`demon_resolver: invalid option '${key}' (${p[key]}), expected [${lo}, ${hi}]`);
    }
  }
  p.roomFloor = Boolean(p.roomFloor);
  p.seed = (Number(p.seed) >>> 0) || DEMON_DEFAULTS.seed;
  return p;
}

/**
 * Compile text / KoeScript into a 10 ms frame plan with bright, lively kawaii demon prosody.
 */
function buildFramePlan(text, p) {
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("demon_resolver: text must be a non-empty string");
  }
  if (text.length > 2000) {
    throw new Error("demon_resolver: text must be <= 2000 characters");
  }

  const trimmed = text.trim();
  const script = trimmed.startsWith("@") ? trimmed : `@demon: ${trimmed}`;
  const css = `@voice demon { pitch: ${p.pitch.toFixed(1)}Hz; mora: ${Math.round(p.mora)}ms; swing: 5.8st; tail: natural; }`;
  const { keyframes } = compileKoeScript(script, css, "demon");

  // Pre-compute phrase-local mora index (mIdx / mTotal) so demon owns its own Japanese rhythm & AP accent!
  const kfMoraIdx = new Int32Array(keyframes.length).fill(-1);
  const kfMoraTotal = new Int32Array(keyframes.length).fill(1);
  const kfIsQuestion = new Uint8Array(keyframes.length);
  const hasQuestionMark = /[？?]/.test(trimmed);
  for (let pa = 0, pb; pa < keyframes.length; pa = pb) {
    if (keyframes[pa].kind === "silence") {
      pb = pa + 1;
      continue;
    }
    pb = pa + 1;
    while (pb < keyframes.length && keyframes[pb].kind !== "silence") pb++;
    let mCount = 0;
    for (let ki = pa; ki < pb; ki++) {
      const kk = keyframes[ki];
      const lbl = kk.sourceLabel || "";
      const isMoraCore = kk.kind === "vowel" || kk.vowelStart === "N" || lbl.includes(":nasal");
      if (isMoraCore) mCount++;
    }
    const tot = Math.max(1, mCount);
    let curM = 0;
    for (let ki = pa; ki < pb; ki++) {
      const kk = keyframes[ki];
      const lbl = kk.sourceLabel || "";
      const isMoraCore = kk.kind === "vowel" || kk.vowelStart === "N" || lbl.includes(":nasal");
      kfMoraIdx[ki] = Math.min(curM, tot - 1);
      kfMoraTotal[ki] = tot;
      if (hasQuestionMark && pb >= keyframes.length - 1) kfIsQuestion[ki] = 1;
      if (isMoraCore) curM++;
    }
  }

  const frames = [];
  let endMs = 0;
  for (let ki = 0; ki < keyframes.length; ki++) {
    const k = keyframes[ki];
    const prevK = ki > 0 ? keyframes[ki - 1] : null;
    const startMs = endMs;
    const mIdx = kfMoraIdx[ki];
    const mTot = kfMoraTotal[ki];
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
    const isOpenVowel = k.kind === "vowel" && (k.vowelStart === "a" || k.vowelStart === "e" || k.vowelStart === "o") && k.dtMs >= 65;

    // Demon-native phrase-position rhythm grouping: warm lead-in -> brisk nimble medial -> warm penultimate -> soft final
    let posRate = 1.0;
    if (k.kind === "vowel" && mTot >= 4 && mIdx >= 0) {
      if (mIdx <= 1) posRate = 1.08;
      else if (mIdx === mTot - 2) posRate = 1.12;
      else if (mIdx === mTot - 1) posRate = 0.95;
      else posRate = 0.95;
    }

    const isIntervocalicVbar =
      p.voice !== "boy" &&
      (k.vowelStart === "voicebar" || (k.sourceLabel || "").includes(":vbar")) &&
      prevK &&
      prevK.kind === "vowel";
    const baseDt =
      k.kind === "closure"
        ? Math.max(62, Math.round(k.dtMs * 1.85))
        : isIntervocalicVbar
          ? Math.min(18, k.dtMs)
          : isHighAfterVoiceless
            ? Math.max(36, Math.round(k.dtMs * 0.56))
            : isAfterTap
              ? Math.max(44, Math.round(k.dtMs * 0.72))
              : isOpenVowel
                ? Math.round(k.dtMs * 1.02)
                : k.dtMs;
    const effDtMs = k.kind === "vowel" ? Math.max(34, Math.round(baseDt * posRate)) : baseDt;
    endMs += effDtMs;
    if (!Number.isFinite(endMs) || endMs > 120000) {
      throw new Error("demon_resolver: utterance exceeds 120 s limit");
    }
    const lbl = k.sourceLabel || "";
    const nasal = k.vowelStart === "N" || lbl.includes(":nasal");
    const vbar = k.vowelStart === "voicebar" || lbl.includes(":vbar");
    const isTap = k.kind === "tap" || lbl.includes(":tap");
    const glide = Boolean(lbl.includes("glide"));
    const fStart = getFormants(k.vowelStart);
    const fEnd = getFormants(k.vowelEnd);
    const gStart = getVowelGains(k.vowelStart);
    const gEnd = getVowelGains(k.vowelEnd);
    const locus = inferConsonantPlace(k.airKey, lbl);

    const makeFrame = (u) => {
      const rawF0 = k.evalF0 ? k.evalF0(u) : mix(k.f0StartHz, k.f0EndHz, u);
      const tEase = nasal ? clamp((u - 0.72) * 3.5, 0, 1) : glide ? u : u * u * (3 - 2 * u);
      const shape = fStart.map((x, j) => mix(x, fEnd[j], tEase));
      const gains = gStart.map((x, j) => mix(x, gEnd[j], tEase));
      // Distinguish bilabial m vs alveolar n nasal murmur formants via locus
      if (nasal && locus) {
        shape[1] = mix(locus[1], fEnd[1], tEase);
        shape[2] = mix(locus[2], fEnd[2], tEase);
      }
      return {
        k,
        u,
        mIdx,
        mTot,
        isQuestion: kfIsQuestion[ki] === 1,
        shape,
        gains,
        locus,
        nasal,
        vbar,
        isTap,
        voiced: k.voicing > 0.1 && rawF0 > 50,
        f0: k.voicing > 0.1 && rawF0 > 50 ? rawF0 : 0,
        releaseDb: 0,
        phraseWaveDb: 0,
        phrasePos: 0,
        phraseLenSec: 0,
      };
    };

    const beforeCount = frames.length;
    while (frames.length * 10 + 5 < endMs) {
      const tMs = frames.length * 10 + 5;
      const u = clamp((tMs - startMs) / Math.max(1e-3, effDtMs), 0, 1);
      frames.push(makeFrame(u));
    }

    // Never drop sub-10ms consonant bursts (p/t/k/b/d/g = 5..9ms), taps (r), or voicebars!
    if (frames.length === beforeCount && (k.kind === "burst" || isTap || vbar || k.kind === "fric" || k.kind === "aspir")) {
      frames.push(makeFrame(0.5));
    }
  }

  const voicedF0s = frames.filter((x) => x.f0 > 0).map((x) => x.f0).sort((a, b) => a - b);
  if (!voicedF0s.length) {
    throw new Error("demon_resolver: no voiced frames produced; please provide Japanese kana/text");
  }

  const medianF0 = voicedF0s[voicedF0s.length >> 1];
  const f0RawExp = p.voice !== "boy" ? 0.32 * p.contrast : p.contrast;
  for (const fr of frames) {
    if (fr.f0 > 0) {
      fr.f0 = clamp(p.pitch * Math.pow(fr.f0 / medianF0, f0RawExp), 155, 560);
    }
  }

  // Demon-native Japanese Accentual Phrase (AP) prosody: warm high-start gentle smiling cascade
  const rng = makeRng(p.seed);
  const driftPhases = [rng() * TWO_PI, rng() * TWO_PI];

  for (let a = 0, b; a < frames.length; a = b) {
    if (frames[a].k.kind === "silence") {
      b = a + 1;
      continue;
    }
    b = a + 1;
    while (b < frames.length && frames[b].k.kind !== "silence") b++;
    const lenFrames = b - a;
    const lenSec = lenFrames / 100;

    for (let j = a; j < b; j++) {
      const fr = frames[j];
      const tSec = (j - a) / 100;
      const remFrames = b - 1 - j;
      const pos = lenFrames > 1 ? (j - a) / (lenFrames - 1) : 0;
      fr.phrasePos = pos;
      fr.phraseLenSec = lenSec;

      // Crisp-yet-soft phrase attack & tidy cute release (never fades out final mora prematurely!)
      const headRamp = -11.0 * Math.exp(-(j - a) / 2.6);
      const tailRamp = -24.0 * Math.exp(-remFrames / (p.voice !== "boy" ? 2.2 : 6.2));
      fr.releaseDb = headRamp + tailRamp;

      // Warm, gentle phrase breath arch: blooms softly on phrase head, settles tenderly (zero late-phrase bark!)
      fr.phraseWaveDb = 1.4 * Math.sin(Math.PI * Math.pow(pos, 0.55)) - 2.6 * Math.pow(pos, 1.15);

      if (fr.f0 > 0) {
        const declSt = -p.declination * clamp(tSec - 0.20 * lenSec, -0.4, 1.1);
        // Gentle smiling demon contour: starts warm & lifted on Mora 0 (~320 Hz), glides softly downward (~260 Hz)
        const mPos = fr.mIdx >= 0 ? fr.mIdx + fr.u : 0;
        let apSt = 0;
        if (fr.mTot >= 3) {
          const prog = clamp(mPos / Math.max(1.5, fr.mTot - 0.5), 0, 1);
          const remM = Math.max(0, fr.mTot - mPos);
          apSt = p.voice !== "boy"
            ? 2.8 * Math.exp(-mPos / 1.30) - 2.3 * Math.pow(prog, 1.0)
            : 1.75 * Math.exp(-mPos / 1.45) - 1.65 * Math.pow(prog, 1.05);
          if (remM < 1.1 && fr.isQuestion) {
            apSt += 2.4 * Math.pow(1.0 - remM / 1.1, 1.4);
          }
        } else {
          apSt = 1.2 * (1.0 - pos) - 0.5 * pos;
        }
        const archSt = 0.45 * Math.sin(Math.PI * pos) - 0.55 * Math.pow(pos, 1.4);
        const driftSt =
          0.16 * Math.sin(TWO_PI * 1.27 * tSec + driftPhases[0]) +
          0.10 * Math.sin(TWO_PI * 2.31 * tSec + driftPhases[1]);
        fr.f0 = clamp(fr.f0 * Math.pow(2, (declSt + 0.35 * archSt + 0.92 * apSt + driftSt) / 12), 155, 560);
      }
    }

    // Smooth 30 ms laryngeal F0 glide across voiced frames inside the phrase (zero stair-steps!)
    const rawPhraseF0 = new Float64Array(lenFrames);
    for (let k = 0; k < lenFrames; k++) rawPhraseF0[k] = frames[a + k].f0;
    for (let k = 0; k < lenFrames; k++) {
      if (rawPhraseF0[k] <= 0) continue;
      let sum = 0;
      let wSum = 0;
      for (let d = -2; d <= 2; d++) {
        const idx = k + d;
        if (idx >= 0 && idx < lenFrames && rawPhraseF0[idx] > 0) {
          const w = d === 0 ? 0.36 : Math.abs(d) === 1 ? 0.24 : 0.08;
          sum += Math.log(rawPhraseF0[idx]) * w;
          wSum += w;
        }
      }
      if (wSum > 0) frames[a + k].f0 = clamp(Math.exp(sum / wSum), 155, 560);
    }
  }

  const postF0s = frames.filter((x) => x.f0 > 0).map((x) => x.f0).sort((a, b) => a - b);
  if (postF0s.length > 0) {
    const postMed = postF0s[postF0s.length >> 1];
    const ratio = p.pitch / postMed;
    for (const fr of frames) {
      if (fr.f0 > 0) fr.f0 = clamp(fr.f0 * ratio, 155, 560);
    }
  }

  return frames;
}

/**
 * Evaluate demon vocal-tract + glottal-source HARMONIC envelope (dB relative to H1) at frequency h.
 * v3.5 ERB Vowel Poles + Silky Wisp:
 *   - Cochlear ERB-width formant resonances (1.4-1.65 ERB) with per-vowel [G1,G2,G3] gains so
 *     every Japanese vowel (a/i/u/e/o) and CV transition is razor-clear at F0 ~ 304 Hz
 *   - Smooth harmonic-to-breath dissolve above 3.4 kHz into silky swaying wisps
 */
function softMax(a, b, kSmooth = 55.0) {
  const diff = a - b;
  return 0.5 * (a + b + Math.sqrt(diff * diff + kSmooth * kSmooth));
}

function evalDemonEnvelope(h, f0, formants, gains, bwErb, nasal, vbar, isTap, voicing, adduction, p, modePerturbDb, tailAmt, wispLift) {
  const [F1, F2, F3, F4] = formants;
  const [G1, G2, G3] = gains;
  const [bw1, bw2, bw3] = bwErb;
  const r = h / Math.max(80, f0);
  const erbH = hzToErb(h);

  // Sundberg High-Pitch F0-F1 tracking so 304 Hz vowels (/i, /u) never lose F1 resonance
  let effF1 = F1;
  let effF2 = F2;
  let effG1 = G1;
  if (f0 > 260.0) {
    const f1Floor = 1.07 * f0 + 24.0;
    if (f1Floor > effF1 * 0.82) {
      effF1 = softMax(effF1, f1Floor, 55.0);
      effF2 = softMax(effF2, effF1 + 330.0, 75.0);
      effG1 = G1 + Math.min(4.0, 3.0 * Math.log2(Math.max(1.0, effF1 / Math.max(180.0, F1))));
    }
  }

  const e1 = hzToErb(clamp(effF1, 175.0, 1450.0));
  const e2 = hzToErb(clamp(effF2, 520.0, 3350.0));
  const e3 = hzToErb(clamp(Math.max(effF2 + 280.0, F3), 1650.0, 4150.0));
  const e4 = hzToErb(clamp(Math.max(F3 + 380.0, F4), 2900.0, 4850.0));

  // Mirror-locked glottal slope matched to real demon's measured voiced spectrum:
  // Effortless, low-force demon vocal-fold slope: warm round low core, gentle relaxed mids (zero forceful push!)
  const isBoy = p.voice === "boy";
  const octFromF0 = Math.log2(Math.max(1.0, r));
  const tiltSlope = (p.tilt - (isBoy ? 1.8 : 2.2)) + 2.8 * (adduction - 0.55);
  const brightAmt = clamp((adduction - 0.35) / 0.55, 0, 1);
  const lipR = (1 - clamp((F1 - 320) / 520, 0, 1)) * (1 - clamp((F2 - 960) / 1850, 0, 1));
  // v17.0 Unshackled true-demon marbling:
  //   - Rounded/back vowels (/o/ in の・こ) carve PITCH-BLACK (-30 dB) above ~2.0 kHz — exact match to real demon!
  //   - Open/front vowels (めが・くり) breathe up to ~6.8 kHz with deep 2D Wagyu marbling pockets!
  const roundHiCarve = !isBoy ? -30.0 * Math.pow(lipR, 0.72) * clamp((h - 1850) / 1050, 0, 1) : 0;
  const girlCeilHz = 5600 + 1600 * wispLift - 2200 * lipR;
  const harmonicCutoff = isBoy
    ? -(9.2 - 1.6 * brightAmt * wispLift) * clamp((h - 1950) / 1400, 0, 1) -
      18.0 * clamp((h - 3200) / 1400, 0, 1)
    : -(1.0 - 0.8 * brightAmt * wispLift) * clamp((h - 2800) / 1800, 0, 1) -
      20.0 * clamp((h - girlCeilHz) / 2200, 0, 1) +
      roundHiCarve;
  const tailLp = -28.0 * tailAmt * clamp((h - 420) / 1450, 0, 1);

  // Respect partial voicing on h-aspiration (0.50), voiced fricatives z/j (0.73), and voiced bursts g/d/b (0.73)
  const vClamped = clamp(voicing ?? 0.96, 0.08, 1.0);
  const voicingBaseDb = vClamped < 0.9 ? 22.0 * Math.log10(vClamped / 0.96) : 0;
  const voicingHiCut = vClamped < 0.9 ? -24.0 * (0.96 - vClamped) * clamp((h - 450) / 1100, 0, 1) : 0;

  // Clean 0-6.5 kHz speaker-identity resonance matched to REAL demon LTAS:
  //   girl: warm H1-H2 (+12 dB), full 700-1200 Hz mouth body (no hollow!), 2.75 kHz demon mask ring, 5.25 kHz demon silk bell
  //   boy : firmer chest-voice H2 (+5.6 dB @ 510 Hz), warm demon 1.76 kHz ring
  const softAmt = clamp((0.72 - adduction) / 0.54, 0, 1);
  const girlH1Db = 3.2 + 1.4 * softAmt;
  const girlH2Db = 4.6 - 1.2 * softAmt;
  const demonLowWarmth = isBoy
    ? 1.4 * Math.exp(-0.5 * Math.pow((r - 1.0) / 0.45, 2)) +
      5.6 * Math.exp(-0.5 * Math.pow((h - 510.0) / 230.0, 2)) +
      3.6 * Math.exp(-0.5 * Math.pow((h - 1760.0) / 340.0, 2))
    : girlH1Db * Math.exp(-0.5 * Math.pow((r - 1.0) / 0.38, 2)) +
      girlH2Db * Math.exp(-0.5 * Math.pow((h - 560.0) / 200.0, 2)) +
      3.2 * Math.exp(-0.5 * Math.pow((h - 980.0) / 260.0, 2)) +
      6.5 * (1 - 0.55 * lipR) * Math.exp(-0.5 * Math.pow((h - 2750.0) / 420.0, 2));

  const glottalDb = -10.5 + tiltSlope * octFromF0 + harmonicCutoff + tailLp + voicingBaseDb + voicingHiCut + demonLowWarmth;

  // Compress open-vowel F1 gain spread in girl mode so /o, /a/ never bark +8 dB louder than /u, /i/
  const girlG1 = isBoy ? (effG1 + 0.9) : (6.8 + 0.42 * (effG1 - 6.5));
  // Clear female F2-F5 harmonic marbling islands (distinct girl tract + demon 5.25 kHz silk bell!)
  const p1 = girlG1 * Math.exp(-0.5 * Math.pow((erbH - e1) / (bw1 * 1.02), 2));
  const p2 = G2 * (isBoy ? 0.84 : 0.70) * Math.exp(-0.5 * Math.pow((erbH - e2) / (isBoy ? bw2 : bw2 * 0.84), 2)) * clamp(((isBoy ? 4100 : 5100) - h) / 1600, isBoy ? 0.16 : 0.24, 1);
  const p3 = (G3 * (isBoy ? 0.54 : 0.48) + 0.8 * wispLift) * Math.exp(-0.5 * Math.pow((erbH - e3) / bw3, 2)) * clamp(((isBoy ? 4300 : 5800) - h) / 1600, isBoy ? 0.06 : 0.22, 1);
  const p4 = (isBoy ? 1.6 : 3.2) * Math.exp(-0.5 * Math.pow((erbH - e4) / 1.4, 2)) * clamp(((isBoy ? 4700 : 6500) - h) / 1600, isBoy ? 0.04 : 0.20, 1);
  const p5 = !isBoy ? (11.5 + 1.8 * wispLift) * (1 - 0.88 * lipR) * Math.exp(-0.5 * Math.pow((h - (5250 + 260 * wispLift)) / 560, 2)) : 0;

  const mid12 = 0.5 * (e1 + e2);
  const sep12 = Math.max(0.5, e2 - e1);
  const valley12 = -clamp((sep12 - 2.1) * (isBoy ? 1.65 : 0.85), 0.0, isBoy ? 6.8 : 3.2) * Math.exp(-0.5 * Math.pow((erbH - mid12) / Math.max(1.05, 0.34 * sep12), 2));

  const mid23 = 0.5 * (e2 + e3);
  const sep23 = Math.max(0.5, e3 - e2);
  const valley23 = -clamp((sep23 - 2.0) * (isBoy ? 1.65 : 1.05), 0.0, isBoy ? 6.8 : 4.0) * Math.exp(-0.5 * Math.pow((erbH - mid23) / Math.max(1.05, 0.34 * sep23), 2));

  const nasalTerm = nasal
    ? (isBoy ? 7.5 : 1.2) * erbBell(erbH, 265, 1.45) - 13.5 * erbBell(erbH, 1280, 2.6) - 18.0 * clamp((h - 1500) / 1400, 0, 1)
    : 0;
  // Natural Japanese lenited intervocalic /g/ in girl mode (continuous flow in めが, no harsh voicebar split!)
  const vbarTerm = vbar
    ? (isBoy ? 4.0 * erbBell(erbH, 225, 1.45) - 18.0 * clamp((h - 480) / 750, 0, 1)
             : 1.5 * erbBell(erbH, 250, 1.5) - 6.0 * clamp((h - 1400) / 1400, 0, 1))
    : 0;
  const tapTerm = isTap
    ? (isBoy ? -9.0 : -18.0) * clamp((h - 420) / 800, 0, 1)
    : 0;

  return glottalDb + p1 + p2 + p3 + p4 + p5 + valley12 + valley23 + nasalTerm + vbarTerm + tapTerm + modePerturbDb;
}

/**
 * Resolve Japanese text / KoeScript into a standard KOE1 v2 binary (52 B / 10 ms, 24 kHz)
 * modeling the `demon` voice profile.
 *
 * @param {string} text Japanese kana, mixed text, or @demon KoeScript
 * @param {object} [options] Overrides for DEMON_DEFAULTS
 * @returns {{ koe: Uint8Array, frames: number, durationSec: number, sampleRate: number, params: object }}
 */
export function resolveDemon(text, options = {}) {
  const p = normalizeOptions(options);
  const track = buildFramePlan(text, p);
  const n = track.length;
  const sr = 24000;
  const hop = 240;

  const koe = new Uint8Array(HEADER_BYTES + FRAME_BYTES * n);
  const dv = new DataView(koe.buffer);
  koe[0] = 0x4b; // 'K'
  koe[1] = 0x4f; // 'O'
  koe[2] = 0x45; // 'E'
  koe[3] = 0x31; // '1'
  dv.setUint16(4, KOE_VERSION, true);
  dv.setUint32(6, sr, true);
  dv.setUint32(10, n * hop, true);
  dv.setUint16(14, hop, true);

  const rng = makeRng(p.seed ^ 0x9e3779b9);

  // Organic 2D vocal-tract marbling modes spanning 0.5..8.2 kHz
  const modeIndices = [3, 4, 5, 7, 9, 11, 14, 16];
  const spatialModes = modeIndices.map((kIdx) => {
    const curve = new Float64Array(N_VOICED_ERB);
    for (let b = 0; b < N_VOICED_ERB; b++) {
      const hz = VOICED_HZ_GRID[b];
      const loW = clamp((hz - 480) / 550, 0, 1);
      const hiW = clamp((8600 - hz) / 2000, 0, 1);
      curve[b] = loW * hiW * Math.cos((Math.PI * kIdx * (b + 0.5)) / N_VOICED_ERB);
    }
    return curve;
  });

  const modeState = new Float64Array(modeIndices.length);
  const phaseCenter = new Float64Array(N_LOW_PHASE);
  const phaseState = new Float64Array(N_LOW_PHASE);
  for (let h = 0; h < N_LOW_PHASE; h++) {
    phaseCenter[h] = wrapPi(h * 2.39996323);
    phaseState[h] = wrapPi(phaseCenter[h] + (rng() - 0.5) * 1.3);
  }

  // Independent smoke-wisp oscillators (frequency drift + density swirl + filament wander)
  // Creates the organic curling/billowing smoke texture seen in 1.8..6 kHz of the demon reference!
  const wispPhases = Array.from({ length: 8 }, () => rng() * TWO_PI);
  let smokeTurbulence = 0;
  let filamentDriftHz = 0;
  let f2Wander = 0;
  let f3Wander = 0;

  const jawLagFrames = p.jawLagMs / 10;
  const tongueLeadFrames = p.tongueLeadMs / 10;

  const isVoiced = (idx) => idx >= 0 && idx < n && track[idx].f0 > 0;

  // Find nearest neighboring voiced vowel formants for genuine coarticulated curving transitions
  const prevVowelShape = new Array(n);
  const nextVowelShape = new Array(n);
  let lastV = null;
  for (let i = 0; i < n; i++) {
    prevVowelShape[i] = lastV;
    if (track[i].f0 > 0) lastV = track[i].shape;
  }
  let nextV = null;
  for (let i = n - 1; i >= 0; i--) {
    nextVowelShape[i] = nextV;
    if (track[i].f0 > 0) nextV = track[i].shape;
  }

  const smoothArtic = (i, dim, leadFrames, widthFrames) => {
    const cur = track[i];
    if (cur.nasal || cur.vbar || cur.isTap) return cur.shape[dim];
    let sum = 0;
    let total = 0;
    for (const sign of [-1, 1]) {
      for (let d = sign < 0 ? 1 : 0; d <= 2; d++) {
        const fr = track[i + sign * d];
        if (!fr || fr.k.kind === "silence" || fr.k.kind === "breath_in" || fr.nasal || fr.vbar || fr.isTap) break;
        if (!fr.f0) continue;
        const w = bell(sign * d, leadFrames * 0.6, widthFrames * 0.75);
        sum += w * fr.shape[dim];
        total += w;
      }
    }
    return total > 0 ? sum / total : cur.shape[dim];
  };

  let adductionEnv = 0.65;
  const rawVoiced = new Float64Array(n * N_VOICED_ERB);
  const rawAir = new Float64Array(n * N_AIR_ERB);

  for (let i = 0; i < n; i++) {
    const fr = track[i];
    const off = HEADER_BYTES + i * FRAME_BYTES;
    const tSec = i * 0.01;

    let edge = 0;
    for (let d = 1; d <= 4; d++) {
      if (!isVoiced(i - d) || !isVoiced(i + d)) {
        edge = (5 - d) / 4;
        break;
      }
    }

    // Evolve organic smoke-wisp state (silky slow billowing + gentle curling eddies, no wild wobble)
    smokeTurbulence = 0.84 * smokeTurbulence + 0.54 * (rng() * 2 - 1);
    filamentDriftHz = 0.90 * filamentDriftHz + 0.43 * (rng() * 2 - 1) * 170;
    f2Wander = 0.91 * f2Wander + 0.41 * (rng() * 2 - 1) * 65;
    f3Wander = 0.90 * f3Wander + 0.43 * (rng() * 2 - 1) * 85;

    const wispWaveA = Math.sin(TWO_PI * 1.25 * tSec + wispPhases[0]) * 0.6 + Math.sin(TWO_PI * 2.6 * tSec + wispPhases[1]) * 0.4;
    const wispWaveB = Math.sin(TWO_PI * 1.65 * tSec + wispPhases[2]) * 0.6 + Math.sin(TWO_PI * 3.5 * tSec + wispPhases[3]) * 0.4;
    const wispWaveC = Math.sin(TWO_PI * 2.15 * tSec + wispPhases[4]) * 0.6 + Math.sin(TWO_PI * 4.4 * tSec + wispPhases[5]) * 0.4;
    const wispLift = clamp(0.5 + 0.28 * wispWaveA + 0.18 * smokeTurbulence, 0, 1);

    for (let m = 0; m < modeIndices.length; m++) {
      const isHi = modeIndices[m] >= 14;
      const alpha = isHi ? 0.88 : 0.90;
      const sigma = (isHi ? 0.72 : 0.68) * (1.0 + 0.2 * edge);
      modeState[m] = alpha * modeState[m] + Math.sqrt(1 - alpha * alpha) * (rng() * 2 - 1) * sigma;
    }

    // Living, curving formant trajectories (crisp vowel targets + gentle coarticulated glide)
    let F1 = smoothArtic(i, 0, -jawLagFrames, 2.0);
    let F2 = smoothArtic(i, 1, tongueLeadFrames, 1.6);
    let F3 = smoothArtic(i, 2, 0.6, 1.8);
    let F4 = fr.shape[3];
    const F5 = fr.shape[4];

    // Gentle coarticulated glide at syllable edges only (preserves crisp vowel center for ASR!)
    if (fr.f0 > 0 && !fr.nasal && !fr.vbar && !fr.isTap) {
      const sweepIn = Math.exp(-fr.u * 6.0);
      const sweepOut = Math.pow(fr.u, 3.6);
      if (prevVowelShape[i]) {
        F2 = mix(F2, prevVowelShape[i][1], 0.16 * sweepIn);
        F3 = mix(F3, prevVowelShape[i][2], 0.14 * sweepIn);
      }
      if (nextVowelShape[i]) {
        F2 = mix(F2, nextVowelShape[i][1], 0.18 * sweepOut);
        F3 = mix(F3, nextVowelShape[i][2], 0.14 * sweepOut);
      }
      // Silky micro-motion (graceful curling smoke bands without blurring vowel identity!)
      F1 = clamp(F1 + 8 * wispWaveA, 240, 980);
      F2 = clamp(F2 + f2Wander * 0.7 + 36 * wispWaveB, 780, 3100);
      F3 = clamp(F3 + f3Wander * 0.75 + 52 * wispWaveC, 2100, 3950);
      F4 = clamp(F4 + 65 * wispWaveA - 45 * wispWaveC, 3600, 4900);
    }

    const jawOpen = clamp((F1 - 320) / 520, 0, 1);
    const tongueFront = clamp((F2 - 960) / 1850, 0, 1);
    const lipRound = (1 - jawOpen) * (1 - tongueFront);
    const vtlScale = p.voice === "boy" ? 0.86 : 1.24;
    const formants = [
      F1 * (p.voice === "boy" ? 0.86 : 1.02),
      F2 * vtlScale * (1 - 0.015 * lipRound),
      F3 * (p.voice === "boy" ? 0.86 : 1.18) * (1 - 0.01 * lipRound),
      F4 * (p.voice === "boy" ? 0.86 : 1.10),
      F5,
    ];

    // Crisp consonant locus pull on CV onset (includes unvoiced stops/frics AND nasal/vbar/tap transitions!)
    if (fr.f0 > 0 && !fr.nasal && !fr.vbar && !fr.isTap) {
      const isConsFrame = (idx) => {
        if (idx < 0 || idx >= n) return false;
        const x = track[idx];
        return x.f0 === 0 || x.nasal || x.vbar || x.isTap;
      };
      const prevCons = isConsFrame(i - 1) ? track[i - 1] : isConsFrame(i - 2) ? track[i - 2] : isConsFrame(i - 3) ? track[i - 3] : null;
      const nextCons = isConsFrame(i + 1) ? track[i + 1] : isConsFrame(i + 2) ? track[i + 2] : null;
      const locF2Scale = p.voice === "boy" ? 0.88 : 1.14;
      const locF3Scale = p.voice === "boy" ? 0.90 : 1.08;
      if (prevCons && prevCons.locus) {
        const w = isConsFrame(i - 1) ? 0.56 : isConsFrame(i - 2) ? 0.30 : 0.12;
        formants[0] = mix(formants[0], prevCons.locus[0], w);
        formants[1] = mix(formants[1], prevCons.locus[1] * locF2Scale, w);
        formants[2] = mix(formants[2], prevCons.locus[2] * locF3Scale, w * 0.72);
      } else if (nextCons && nextCons.locus) {
        const w = isConsFrame(i + 1) ? 0.28 : 0.12;
        formants[1] = mix(formants[1], nextCons.locus[1] * locF2Scale, w);
        formants[2] = mix(formants[2], nextCons.locus[2] * locF3Scale, w * 0.55);
      }
    }

    // Time-varying ERB formant bandwidths (crisp separation without missing 304 Hz harmonics)
    const bwScale = 1.0 + 0.08 * edge;
    const bwErb = [
      1.26 * bwScale * (1.0 + 0.06 * wispWaveA),
      1.30 * bwScale * (1.0 + 0.08 * wispWaveB),
      1.48 * bwScale * (1.0 + 0.09 * wispWaveC),
    ];

    const tailAmt = fr.phrasePos > (p.voice !== "boy" ? 0.88 : 0.72) ? Math.pow((fr.phrasePos - (p.voice !== "boy" ? 0.88 : 0.72)) / (p.voice !== "boy" ? 0.12 : 0.28), 1.8) : 0;

    const isBoyVoice = p.voice === "boy";
    // Gentle, unforced onset & crisp cute tail release (real demon exhaleTailMs ~ 7.5 ms!)
    const riseDb = isVoiced(i - 1) ? (isVoiced(i - 2) ? 0 : -2.2) : -6.2;
    const fallDb = isVoiced(i + 1) ? (isVoiced(i + 2) ? 0 : -2.2) : (isBoyVoice ? -5.5 : -7.4);

    const isVowel = fr.k.kind === "vowel";
    const isHighV = isVowel && (fr.k.vowelStart === "u" || fr.k.vowelStart === "i");
    const afterVoiceless =
      i > 0 &&
      (track[i - 1].k.kind === "burst" || track[i - 1].k.kind === "fric" || (i > 1 && track[i - 2].k.kind === "burst")) &&
      (track[Math.max(0, i - 1)].k.voicing ?? 0) < 0.25;
    const pulse = isVowel ? clamp((fr.k.dtMs - 30) / 50, 0, 1) : 0;
    // Law #3: Real demon weightless high pitch (effortSlope ~ 0.22 dB/st — never shouts on high notes!)
    const pitchAccentDb = fr.f0 > 0
      ? (isBoyVoice ? clamp(5.0 * Math.log2(fr.f0 / p.pitch), -4.8, 4.2) : clamp(1.6 * Math.log2(fr.f0 / p.pitch), -2.0, 1.6))
      : 0;
    // Gentle teardrop contour on high close vowels (/u, /i) without crushing them 15 dB below open vowels (eliminates late-phrase bark!)
    const dropletDb = isHighV
      ? (isBoyVoice ? -5.8 : -2.6) * Math.pow(Math.abs(fr.u - 0.38) / 0.62, 1.55)
      : 0;
    const sonorityDb = isVowel
      ? 1.2 * (jawOpen - 0.42) - (isHighV ? (afterVoiceless ? (isBoyVoice ? 7.2 : 4.8) : (isBoyVoice ? 5.4 : 2.6)) : 0) - (fr.isTap ? (isBoyVoice ? 4.2 : 2.4) : 0) + dropletDb
      : 0;
    const sylArch = pulse * (1.2 * Math.exp(-Math.pow((fr.u - 0.30) / 0.32, 2)) - 2.4 * Math.pow(fr.u, 2.0));
    // Tender affectionate phrase melt (peaks warmly on phrase head, stays gentle through tail — zero -24 dB bark!)
    const gentleDeclineDb = !isBoyVoice ? -5.2 * Math.pow(clamp((fr.phrasePos - 0.16) / 0.84, 0, 1), 1.10) : 0;
    const tailRelaxDb = (isBoyVoice ? -6.8 : -2.8) * tailAmt;

    // Natural, living human voice onset (zero artificial chirp-spike gimmick!)
    let f0Out = fr.f0;
    if (f0Out > 0) {
      const onsetScoopSt = isBoyVoice
        ? (!isVoiced(i - 1) ? -0.55 : !isVoiced(i - 2) ? -0.18 : 0)
        : (!isVoiced(i - 1) ? 0.35 : !isVoiced(i - 2) ? 0.12 : 0);
      const tailCurlSt = !isBoyVoice && !isVoiced(i + 1) && fr.phrasePos > 0.88 ? 0.35 : 0;
      const vibAmt = isVowel && fr.k.dtMs >= 65 ? 0.12 * Math.sin(Math.PI * fr.u) : 0.03;
      const microVibSt = vibAmt * Math.sin(TWO_PI * 5.2 * tSec + wispPhases[2]);
      const microSt =
        (0.025 + 0.14 * edge * edge) * (rng() * 2 - 1) +
        0.12 * wispWaveA +
        microVibSt -
        0.08 * jawOpen +
        onsetScoopSt +
        tailCurlSt;
      f0Out = clamp(f0Out * Math.pow(2, microSt / 12), 155, 560);
    }

    const levelDb =
      -13.5 +
      clamp(fr.k.gainDb, -16, 4) +
      pitchAccentDb +
      sonorityDb +
      fr.releaseDb +
      fr.phraseWaveDb +
      riseDb +
      fallDb +
      sylArch +
      gentleDeclineDb +
      tailRelaxDb -
      0.5 * edge;

    // Drive vocal-fold adduction directly from live vocal loudness (levelDb):
    // Girl mode keeps a softer, pillowy touch (ceiling 0.80, extra-light on voiceless+high-vowel droplets) -> sweet intimate HNR ~ 7 dB!
    const loudNorm = clamp((levelDb + 26.0) / 16.0, 0, 1);
    const highSoft = !isBoyVoice && isHighV && afterVoiceless ? 0.16 : 0;
    const targetAdduction = fr.f0 > 0
      ? clamp(0.24 + (isBoyVoice ? 0.68 : 0.56) * loudNorm + 0.08 * jawOpen - highSoft - (fr.nasal ? 0.16 : 0) - (fr.vbar ? 0.24 : 0) - 0.12 * edge, 0.18, isBoyVoice ? 0.96 : 0.80)
      : 0.18;
    adductionEnv += 0.85 * (targetAdduction - adductionEnv);

    dv.setUint16(off, f0Out > 0 ? Math.round(f0Out * 32) : 0, true);
    // Real human laryngeal micro-jitter & shimmer even on sustained vowels (dissolves rigid parallel synth rails!)
    const baseJit = (isBoyVoice ? 10 : 15) + 6 * (0.5 + 0.5 * wispWaveB);
    const baseShim = (isBoyVoice ? 14 : 20) + 8 * (0.5 + 0.5 * wispWaveA) + 8 * tailAmt;
    koe[off + 2] = f0Out > 0 ? clamp(Math.round(baseJit + 34 * edge * edge), 0, 255) : 0;
    koe[off + 3] = f0Out > 0 ? clamp(Math.round(baseShim + 42 * edge * edge), 0, 255) : 0;

    // 28-ERB Voiced Harmonic Spectral Envelope + 2D Wagyu Marbling Field (zeros parked on REAL demon's 4.25 kHz & 7.35 kHz valleys!)
    const zero1Hz = 4250 + 460 * wispWaveA + 280 * smokeTurbulence;
    const zero2Hz = 7350 + 480 * wispWaveC - 260 * (filamentDriftHz / 170);
    for (let b = 0; b < N_VOICED_ERB; b++) {
      if (f0Out > 0) {
        const h = VOICED_HZ_GRID[b];
        let perturb = 0;
        for (let m = 0; m < modeIndices.length; m++) perturb += modeState[m] * spatialModes[m][b];
        if (!isBoyVoice && h > 1100) {
          const fLog = Math.log2(h / 1000);
          const hiMask = clamp((h - 1100) / 1200, 0, 1);
          const z1 = -11.5 * bell(h, zero1Hz, 340 + 90 * (0.5 + 0.5 * wispWaveB));
          const z2 = -16.0 * bell(h, zero2Hz, 460 + 120 * (0.5 - 0.5 * wispWaveA));
          const marble2D =
            4.2 * Math.sin(TWO_PI * (1.35 * tSec + 2.25 * fLog) + wispPhases[3]) +
            3.4 * Math.cos(TWO_PI * (2.15 * tSec - 2.75 * fLog) + wispPhases[5]) +
            2.2 * smokeTurbulence * Math.sin(3.6 * fLog + wispWaveB);
          perturb = perturb * 1.6 + hiMask * (z1 + z2 + marble2D);
        }
        const envDb = evalDemonEnvelope(h, f0Out, formants, fr.gains, bwErb, fr.nasal, fr.vbar, fr.isTap, fr.k.voicing, adductionEnv, p, perturb, tailAmt, wispLift);
        rawVoiced[i * N_VOICED_ERB + b] = levelDb + envDb;
      } else {
        rawVoiced[i * N_VOICED_ERB + b] = DB_FLOOR;
      }
    }

    // Low 8-harmonic glottal phase offsets
    for (let h = 0; h < N_LOW_PHASE; h++) {
      const pull = -0.012 * wrapPi(phaseState[h] - phaseCenter[h]);
      const kick = (0.25 + 0.06 * edge) * (rng() * 2 - 1);
      phaseState[h] = wrapPi(phaseState[h] + pull + kick);
      const qPhase = clamp(Math.round(((phaseState[h] + Math.PI) / TWO_PI) * 255), 0, 255);
      koe[off + 32 + h] = f0Out > 0 ? qPhase : 128;
    }

    // 12-ERB Air / Breath / Consonant Noise
    // v3.8 Mirror-Locked Demon: zero mic-breath sizzle (whisperP75 ~ -16 dB, highToLow ~ -23 dB),
    // delicate swaying wisps riding strictly inside the voice's own loudness envelope.
    const isNoise = fr.k.kind === "fric" || fr.k.kind === "burst" || fr.k.kind === "aspir" || fr.k.kind === "breath_in";
    const airKey = (fr.k.airKey || "").toLowerCase();

    const sylRise = Math.pow(clamp(fr.u, 0, 1), 0.85);
    const sylWispArch = Math.sin(Math.PI * clamp(fr.u, 0.04, 0.96));
    const plumeCeilingHz = clamp(
      3400 +
        1100 * tongueFront +
        650 * jawOpen +
        750 * sylRise +
        450 * wispWaveA -
        (fr.nasal ? 1300 : 0) -
        1400 * tailAmt,
      2300,
      6800
    );

    const wispPresence = clamp(
      0.18 +
        0.30 * tongueFront +
        0.16 * jawOpen +
        0.24 * sylWispArch +
        0.18 * wispWaveA +
        0.10 * smokeTurbulence -
        (fr.nasal ? 0.55 : 0) -
        (fr.vbar ? 0.70 : 0) -
        0.75 * tailAmt,
      0.0,
      1.0
    );

    const wispCenter1 = clamp(Math.max(2400, formants[1] * 1.15) + 120 * wispWaveB + filamentDriftHz * 0.3, 2300, 3600);
    const wispCenter2 = clamp(formants[2] * 1.08 + 160 * wispWaveC - filamentDriftHz * 0.35, 2800, 5000);
    const wispCenter3 = clamp(
      4300 + 1500 * sylRise + 580 * wispWaveA + 380 * tongueFront - 320 * wispWaveB,
      3900,
      7400
    );
    const wispWidth1 = 210 + 65 * (0.5 + 0.5 * wispWaveA);
    const wispWidth2 = 260 + 90 * (0.5 - 0.5 * wispWaveB);
    const wispWidth3 = 600 + 200 * (0.5 + 0.5 * wispWaveC);
    const valleyMidHz = 0.5 * (wispCenter1 + wispCenter2);

    for (let j = 0; j < N_AIR_ERB; j++) {
      const h = AIR_HZ_GRID[j];
      let airDb = p.roomFloor
        ? -75.5 - 5.5 * Math.max(0, Math.log2(h / 250)) + (rng() * 2 - 1) * 0.4
        : DB_FLOOR;

      if (fr.k.kind === "closure") {
        // True velar/alveolar/bilabial closure silence (pressure buildup before plosive laser release)
        airDb = Math.max(airDb, -76.0 - 12.0 * Math.abs(Math.log2(h / 550)));
      }

      if (f0Out > 0) {
        const freqNorm = Math.log2(Math.max(1, h / 1000));
        const diagonalSwirl =
          1.5 * Math.sin(TWO_PI * (0.95 * tSec - 1.35 * freqNorm) + wispPhases[6]) +
          1.1 * Math.sin(TWO_PI * (1.55 * tSec - 2.05 * freqNorm) + wispPhases[7]) +
          0.9 * smokeTurbulence * Math.cos(2.2 * freqNorm - wispWaveB);

        const filament1 = (11.5 + 1.8 * wispWaveA) * bell(h, wispCenter1, wispWidth1);
        const filament2 = ((isBoyVoice ? 12.0 : 6.2) + 1.6 * wispWaveC) * bell(h, wispCenter2, wispWidth2);
        const interRibbonValley = -9.0 * bell(h, valleyMidHz, 220);

        // Sculpted narrow horizontal smoke ribbons with deep dark valleys (eliminates grainy static rectangle!)
        const wispRibbon3Hz = wispCenter3;
        const wispRibbon4Hz = 5650 + 520 * sylRise + 340 * wispWaveC;
        const wispRibbon5Hz = 7600 + 480 * wispWaveB - 300 * wispWaveA;
        const midWispTrim = isBoyVoice ? 1.0 : 0.62;
        const risingTendril =
          (4.8 + 6.8 * Math.pow(wispPresence, 1.4)) * midWispTrim * bell(h, wispRibbon3Hz, 380 + 80 * (0.5 + 0.5 * wispWaveC)) +
          (1.2 + 6.8 * Math.pow(wispPresence, 2.0)) * midWispTrim * bell(h, wispRibbon4Hz, 480) +
          (0.2 + 5.2 * Math.pow(wispPresence, 2.6)) * bell(h, wispRibbon5Hz, 580);
        const upperValley =
          -8.0 * bell(h, 0.5 * (wispCenter2 + wispRibbon3Hz), 280) -
          7.5 * bell(h, 0.5 * (wispRibbon3Hz + wispRibbon4Hz), 340) -
          6.5 * bell(h, 0.5 * (wispRibbon4Hz + wispRibbon5Hz), 420);

        const afterNasal =
          (i > 0 && track[i - 1].nasal) ||
          (i > 1 && track[i - 2].nasal) ||
          (i > 2 && track[i - 3].nasal) ||
          (i > 3 && track[i - 4].nasal);
        const roundDarkCut = isBoyVoice
          ? -(4.0 * lipRound + (afterNasal ? 2.5 : 0)) * clamp((h - 3800) / 2200, 0, 1)
          : -(32.0 * Math.pow(lipRound, 0.72) + (afterNasal ? 14.0 : 0)) * clamp((h - 1850) / 1050, 0, 1);

        const loCut = -36.0 * clamp((2100 - h) / 1200, 0, 1);
        const hiCut = -(13.5 - 6.5 * wispPresence) * clamp((h - plumeCeilingHz) / 3800, 0, 1);
        // True real-demon 7.25 kHz piriform dark canyon + floating 9-11.8 kHz clouds on めが・くり (pitch-black on の・こ!)
        const piriformMoat = !isBoyVoice ? -22.0 * bell(h, 7250 + 260 * wispWaveB, 660) : 0;
        const highSteam =
          !isBoyVoice && !fr.nasal && !fr.isTap && lipRound < 0.28
            ? 38.0 * Math.pow(clamp((1 - lipRound) * (0.45 + 0.55 * wispPresence), 0, 1), 1.0) * bell(h, 10100 + 680 * wispWaveA, 1750)
            : 0;
        const nyquistSoft = isBoyVoice
          ? -13.0 * clamp((h - 9400) / 2600, 0, 1)
          : -16.0 * clamp((h - (6400 + 1200 * wispLift - 2000 * lipRound)) / 2200, 0, 1) + piriformMoat + highSteam;
        const nasalCut = fr.nasal ? (isBoyVoice ? -16.0 : -28.0) : 0;
        const vbarCut = fr.vbar ? (isBoyVoice ? -22.0 : -8.0) : 0;
        const tapAirCut = !isBoyVoice && fr.isTap ? -22.0 : 0;
        const tailCut = -7.5 * tailAmt * clamp((h - 1350) / 2200, 0, 1);

        const prevSil1 = i > 0 && track[i - 1].k.kind === "silence";
        const prevSil2 = i > 1 && track[i - 2].k.kind === "silence";
        const silenceOnsetSoft = prevSil1 ? -12.0 : prevSil2 ? -5.0 : 0;
        const effBreath = p.breath > 0 ? 2.1 * Math.tanh(p.breath / 4.0) : p.breath;

        // v17.0 Unshackled true-demon air: crisp 7.25 kHz canyon + floating 9-12 kHz clouds on めが・くり + pitch-black >2 kHz on の・こ
        const voicedAir =
          levelDb -
          (isBoyVoice ? 44.0 : 47.5) +
          roundDarkCut +
          silenceOnsetSoft +
          filament1 +
          filament2 +
          risingTendril +
          interRibbonValley +
          upperValley +
          diagonalSwirl +
          loCut +
          hiCut +
          nyquistSoft +
          nasalCut +
          vbarCut +
          tapAirCut +
          tailCut +
          effBreath +
          (isBoyVoice ? 12.5 : 14.5) * (adductionEnv - 0.55) -
          2.0 * edge;
        airDb = Math.max(airDb, voicedAir);
      }

      if (isNoise) {
        const isBurst = fr.k.kind === "burst";
        const isBreathIn = fr.k.kind === "breath_in";
        const rampEnv = isBurst
          ? 20 * Math.log10(0.68 + 0.32 * Math.sin(Math.PI * clamp(fr.u, 0.15, 0.85))) - 1.8 * fr.u
          : 20 * Math.log10(0.34 + 0.66 * Math.sin(Math.PI * fr.u));

        // Sweeping consonant friction center (curves into the following vowel's F2/F3!)
        const nextF2 = nextVowelShape[i] ? nextVowelShape[i][1] : 1800;
        const coartShift = (nextF2 - 1500) * 0.45 * fr.u;

        let centerHz = 3400 + coartShift;
        let widthFactor = 0.52;
        let consLevel = -33.5;
        let spireBoost = 0;

        if (airKey === "s" || airKey === "ts") {
          centerHz = 7200 + 280 * Math.sin(Math.PI * fr.u) + coartShift * 0.35;
          widthFactor = 0.44;
          consLevel = -35.2;
          spireBoost = 1.6 * bell(h, 7400, 1800);
        } else if (airKey === "sh" || airKey === "ch") {
          centerHz = 4000 + coartShift * 0.55;
          widthFactor = 0.48;
          consLevel = -35.5;
          spireBoost = 1.6 * bell(h, 5600, 1700);
        } else if (airKey === "hy") {
          centerHz = 3500 + coartShift * 0.6;
          widthFactor = 0.52;
          consLevel = -35.0;
          spireBoost = 1.6 * bell(h, 5200, 1800);
        } else if (airKey === "ky") {
          centerHz = 3300 + coartShift * 0.7;
          widthFactor = isBurst ? 1.45 : 0.46;
          consLevel = isBurst ? -45.5 : -39.5;
          spireBoost = isBurst
            ? 4.2 * bell(h, 2800, 420) - 4.0 * Math.max(0, Math.log2(h / 2600))
            : 1.6 * bell(h, 5000, 1600);
        } else if (airKey.startsWith("k")) {
          // Real /k/ weightless razor-thin 0-10 kHz laser: velar pinch core + gentle natural tilt (contrast, not air-slap!)
          const pinchHz = clamp(nextF2 * 1.18, 1650, 2950);
          centerHz = pinchHz;
          widthFactor = isBurst ? 1.55 : 0.48;
          consLevel = isBurst ? -40.2 : -33.5;
          spireBoost = isBurst
            ? 5.2 * bell(h, pinchHz, 340) - 4.2 * Math.max(0, Math.log2(h / Math.max(pinchHz, 2200)))
            : 1.8 * bell(h, 4400, 1500);
        } else if (airKey === "t") {
          centerHz = 4800 + coartShift * 0.35;
          widthFactor = isBurst ? 1.45 : 0.46;
          consLevel = isBurst ? -48.5 : -35.0;
          spireBoost = isBurst
            ? 2.2 * bell(h, 4800, 1400) - 3.8 * Math.max(0, Math.log2(h / 4200))
            : 1.8 * bell(h, 6000, 1600);
        } else if (airKey === "p") {
          centerHz = clamp(1500 + coartShift * 0.5, 950, 2400);
          widthFactor = isBurst ? 1.4 : 0.58;
          consLevel = isBurst ? -40.8 : -33.0;
          spireBoost = isBurst
            ? 3.8 * bell(h, 1500, 560) - 4.5 * Math.max(0, Math.log2(h / 1800))
            : 1.2 * bell(h, 3600, 1600);
        } else if (airKey === "f") {
          centerHz = 1950 + coartShift * 0.45;
          widthFactor = 0.58;
          consLevel = -34.0;
          spireBoost = 1.5 * bell(h, 4600, 1800);
        } else if (airKey === "h") {
          centerHz = clamp(nextF2 * 1.12, 1400, 3200);
          widthFactor = 0.55;
          consLevel = -34.2;
          spireBoost = 1.5 * bell(h, 4800, 1800);
        } else if (isBreathIn) {
          centerHz = 2800 + 250 * wispWaveA;
          widthFactor = 0.66;
          consLevel = -42.0;
          spireBoost = 1.5 * bell(h, 5600, 1900);
        }

        const turbWisp = 1.0 * Math.sin(TWO_PI * (2.6 * tSec - 0.0004 * h) + wispPhases[0]);
        const shapeSlope = isBurst ? -1.4 : -6.8;
        const shapeDb = shapeSlope * Math.pow((h - centerHz) / (centerHz * widthFactor + 900), 2);
        const lowBodyDb = (airKey === "s" ? -58 : airKey === "sh" ? -48 : isBurst ? -41 : -44) - 10 * Math.abs(Math.log2(h / 900));
        const consNyqSoft = isBurst
          ? -(isBoyVoice ? 4.0 : 8.5) * clamp((h - 6200) / 3600, 0, 1)
          : -(isBoyVoice ? 22.0 : 24.0) * clamp((h - (isBoyVoice ? 8200 : 6200)) / 2800, 0, 1);
        const tiltConsScale = 0.65 * Math.min(0, p.tilt - DEMON_DEFAULTS.tilt);
        const phraseConsSoft = 1.0 * Math.min(0, fr.phraseWaveDb + gentleDeclineDb);
        const girlConsTrim = !isBoyVoice ? -2.5 : 0;
        const consDb =
          Math.max(lowBodyDb, consLevel + shapeDb + spireBoost + turbWisp) +
          consNyqSoft +
          rampEnv +
          clamp(fr.k.gainDb, -8, 1.5) +
          tiltConsScale +
          phraseConsSoft +
          girlConsTrim +
          Math.min(0, p.breath) * 0.4;
        airDb = Math.max(airDb, consDb);
      }

      rawAir[i * N_AIR_ERB + j] = airDb;
    }
  }

  // Soft 1-frame vowel-onset adduction ramp after voiceless burst (zero fat post-burst wall!)
  for (let i = 0; i < n - 1; i++) {
    if (track[i].k.kind !== "burst") continue;
    const isVoicelessStop = (track[i].k.voicing ?? 0) < 0.2;
    if (isVoicelessStop && track[i + 1].f0 > 0) {
      for (let b = 0; b < N_VOICED_ERB; b++) {
        if (rawVoiced[(i + 1) * N_VOICED_ERB + b] > DB_FLOOR + 5) {
          rawVoiced[(i + 1) * N_VOICED_ERB + b] -= 6.0;
        }
      }
    }
  }

  // Band-specific asymmetric temporal inertia on voiced upper bands (1.5..4.5 kHz):
  for (let b = 0; b < N_VOICED_ERB; b++) {
    const h = VOICED_HZ_GRID[b];
    if (h >= 1600) {
      const decayPer10ms = h < 2800 ? 11.5 : 9.0;
      for (let i = 1; i < n; i++) {
        if (track[i].k.kind === "silence" || track[i].k.kind === "closure") continue;
        const prev = rawVoiced[(i - 1) * N_VOICED_ERB + b];
        const cur = rawVoiced[i * N_VOICED_ERB + b];
        if (cur < prev - decayPer10ms && prev > DB_FLOOR + 12) {
          rawVoiced[i * N_VOICED_ERB + b] = prev - decayPer10ms;
        }
      }
    }
    for (let i = 0; i < n; i++) {
      koe[HEADER_BYTES + i * FRAME_BYTES + 4 + b] = dbToQ(rawVoiced[i * N_VOICED_ERB + b]);
    }
  }

  // Band-specific asymmetric airflow inertia on air (>= 1.8 kHz):
  // Keeps stop closures 100% pitch-black and preserves razor-thin 0-10 kHz vertical laser columns!
  for (let j = 0; j < N_AIR_ERB; j++) {
    const h = AIR_HZ_GRID[j];
    if (h >= 1800) {
      const maxRise = h >= 5000 ? 4.4 : h >= 3500 ? 5.2 : 9.0;
      const maxFall = h >= 5000 ? 7.5 : h >= 3500 ? 8.0 : 8.5;
      for (let i = n - 2; i >= 0; i--) {
        if (track[i].k.kind === "silence" || track[i].k.kind === "closure") continue;
        const cur = rawAir[i * N_AIR_ERB + j];
        const nxt = rawAir[(i + 1) * N_AIR_ERB + j];
        if (nxt - cur > maxRise) {
          rawAir[i * N_AIR_ERB + j] = Math.min(cur + 11.0, nxt - maxRise);
        }
      }
      for (let i = 1; i < n; i++) {
        if (track[i].k.kind === "closure" || track[i].k.kind === "burst") continue;
        // Let burst drop cleanly to its thin post-burst veil without smearing the laser wider!
        if (track[i - 1].k.kind === "burst") continue;
        const prev = rawAir[(i - 1) * N_AIR_ERB + j];
        const cur = rawAir[i * N_AIR_ERB + j];
        if (cur > prev + maxRise) {
          rawAir[i * N_AIR_ERB + j] = prev + maxRise;
        } else if (cur < prev - maxFall) {
          rawAir[i * N_AIR_ERB + j] = prev - maxFall;
        }
      }
    }
    for (let i = 0; i < n; i++) {
      koe[HEADER_BYTES + i * FRAME_BYTES + 40 + j] = dbToQ(rawAir[i * N_AIR_ERB + j]);
    }
  }

  return {
    koe,
    frames: n,
    durationSec: n * 0.01,
    sampleRate: sr,
    params: p,
  };
}

/**
 * Simple 2x linear/cubic upsampler (24 kHz -> 48 kHz) with zero-phase 4-tap Catmull-Rom interpolation
 * followed by a gentle 1-pole ultrasonic smoother. Keeps pure JS zero-dep and exact length.
 */
function upsample24To48(pcm24) {
  const n = pcm24.length;
  const out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const xm1 = pcm24[i > 0 ? i - 1 : 0];
    const x0 = pcm24[i];
    const x1 = pcm24[i + 1 < n ? i + 1 : n - 1];
    const x2 = pcm24[i + 2 < n ? i + 2 : n - 1];
    out[2 * i] = x0;
    // Catmull-Rom midpoint at t = 0.5
    out[2 * i + 1] = 0.5 * (x0 + x1) + 0.0625 * ((x0 - xm1) + (x1 - x2));
  }
  return out;
}

/**
 * Render a KOE1 v2 byte stream produced by `resolveDemon` (or any KOE1 file) to PCM and WAV.
 *
 * @param {Uint8Array} koeBytes Standard KOE1 binary
 * @param {object} [options] { sampleRate: 48000 | 24000, normalize: true }
 * @returns {{ pcm: Float32Array, sr: number, wav: Uint8Array }}
 */
export function renderDemon(koeBytes, options = {}) {
  const targetSr = options.sampleRate ?? 48000;
  if (targetSr !== 48000 && targetSr !== 24000) {
    throw new RangeError(`renderDemon: unsupported sampleRate ${targetSr} (use 48000 or 24000)`);
  }
  const bytes = koeBytes instanceof Uint8Array ? koeBytes : new Uint8Array(koeBytes);
  // Validate KOE1 header strictly via canonical parser
  const parsed = parseKoeBytes(bytes);

  const { pcm: pcm24, sr: baseSr } = renderKoeToWav(bytes);
  let pcm = pcm24;
  let sr = baseSr;

  if (targetSr === 48000 && baseSr === 24000) {
    pcm = upsample24To48(pcm24);
    sr = 48000;
  }

  // KOE1-driven 3.5 ms Temporal Laser-Focusing Lens on voiceless plosive bursts:
  // Compresses the 20 ms Hann-smeared KOE1 burst wall into a razor-thin 3.5 ms Pillar of Light (光の柱)!
  {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const nFrames = Math.floor((bytes.byteLength - HEADER_BYTES) / FRAME_BYTES);
    const hop24 = dv.getUint16(14, true) || 240;
    const hopSmp = Math.round((hop24 * sr) / baseSr);
    const frameF0 = new Uint16Array(nFrames);
    const frameAirMax = new Float64Array(nFrames);
    for (let i = 0; i < nFrames; i++) {
      const off = HEADER_BYTES + i * FRAME_BYTES;
      frameF0[i] = dv.getUint16(off, true);
      let mxQ = 0;
      for (let j = 0; j < N_AIR_ERB; j++) {
        const q = bytes[off + 40 + j];
        if (q > mxQ) mxQ = q;
      }
      frameAirMax[i] = DB_FLOOR + mxQ * DB_STEP;
    }
    // KOE1-driven Weightless 1.9 ms Minimum-Phase Coherent Pillar of Light (光の柱) on voiceless plosives:
    // Matches real demon's measured physics: FWHM ~1.9 ms, Crest ~16 dB, bright 0-3.5 kHz golden core +
    // razor-thin 3.5-10 kHz hairline from contrast & sub-ms release spark — ZERO air-slapping noise blast!
    const sigmaSmp = 0.00080 * sr; // 0.80 ms sigma (~1.9 ms FWHM needle-thin width)
    const halfWin = Math.round(0.011 * sr);
    for (let i = 1; i < nFrames - 1; i++) {
      // Detect voiceless plosive burst: unvoiced frame jumping >= 16 dB out of an unvoiced closure
      if (frameF0[i] === 0 && frameF0[i - 1] === 0 && frameAirMax[i] - frameAirMax[i - 1] >= 16.0 && frameAirMax[i] > -52.0) {
        const off = HEADER_BYTES + i * FRAME_BYTES;
        // Read burst spectral pinch frequency directly from KOE1 air bands (800..6500 Hz)
        let pinchHz = 2200;
        let bestQ = -1;
        for (let j = 0; j < N_AIR_ERB; j++) {
          const hz = AIR_HZ_GRID[j];
          if (hz >= 800 && hz <= 6500) {
            const q = bytes[off + 40 + j];
            if (q > bestQ) {
              bestQ = q;
              pinchHz = hz;
            }
          }
        }
        const center = i * hopSmp + (hopSmp >> 1);
        // Measure following vowel RMS so the laser is locked to vowel loudness (never slaps louder than the vowel!)
        const v0 = Math.min(pcm.length, center + Math.round(0.022 * sr));
        const v1 = Math.min(pcm.length, center + Math.round(0.075 * sr));
        let vSumSq = 0;
        for (let k = v0; k < v1; k++) vSumSq += pcm[k] * pcm[k];
        const vowelRms = v1 > v0 ? Math.sqrt(vSumSq / (v1 - v0)) : 0.08;
        const targetAmp = clamp(vowelRms * 1.22, 0.015, 0.17);

        // 1. Focus the KOE1 aerodynamic noise into a whisper-light 1.8 ms needle & carve dark contrast moat
        const s0 = Math.max(0, center - halfWin);
        const s1 = Math.min(pcm.length, center + halfWin);
        for (let k = s0; k < s1; k++) {
          const dt = k - center;
          const focus = Math.exp(-0.5 * (dt / sigmaSmp) * (dt / sigmaSmp));
          pcm[k] *= 0.03 + 0.05 * focus;
        }

        // 2. Add phase-coherent minimum-phase vocal-tract release impulse (crest ~16 dB, zero air-slap!)
        const impLen = Math.min(pcm.length - center, Math.round(0.008 * sr));
        const coreHz = clamp(pinchHz, 1200, 2050);
        const bodyHz = clamp(coreHz * 0.38, 480, 920);
        for (let m = 0; m < impLen; m++) {
          const t = m / sr;
          // Smooth 0.20 ms onset ramp (zero digital step click)
          const atk = 1.0 - Math.exp(-t / 0.00020);
          // Golden velar/stop pinch core (0-2.8 kHz bright needle)
          const core = Math.sin(TWO_PI * coreHz * t) * Math.exp(-t / 0.00095);
          // Warm lower tract cavity body (0.4-1.0 kHz)
          const body = 0.48 * Math.sin(TWO_PI * bodyHz * t) * Math.exp(-t / 0.0013);
          // Delicate sub-ms 3.5-10 kHz laser hairline scaled to effortless demon level
          const uSpark = t / 0.00022;
          const spark = 0.0018 * Math.sin(TWO_PI * (3800 + 6200 * Math.min(1, uSpark)) * t) * Math.exp(-uSpark);
          pcm[center + m] += targetAmp * atk * (core + body + spark);
        }
      }
    }

    // KOE1-driven 7-stage Minimum-Phase Demon Voice-Acting (声芸) Resonance Placement Resonator:
    // Controls resonance placement (not artificial VTL shrinking):
    //   1) -0.5 dB @ 540 Hz  (gentle H2 chest-press trim -> locks H1-H2 to real demon +10 dB)
    //   2) -2.5 dB @ 1280 Hz (clears throaty mid-band honk)
    //   3) +3.2 dB @ 1760 Hz (demon's unmistakable mask / head-voice ring)
    //   4) +3.2 dB @ 2950 Hz (voice-acting upper-tract sparkle & F3/F4 focus)
    //   5) -4.2 dB @ 4520 Hz (swaying upper-tract dip)
    //   6) +6.2 dB @ 5550 Hz (real demon's measured 5.1-5.7 kHz silk brilliance)
    //   7) -9.5 dB @ 7180 Hz (real demon's measured 7.18 kHz piriform fossa anatomical notch)
    const makePeaking = (fc, q, gainDb) => {
      const A = Math.pow(10, gainDb / 40);
      const w0 = (TWO_PI * fc) / sr;
      const cw = Math.cos(w0);
      const alpha = Math.sin(w0) / (2 * q);
      const a0 = 1 + alpha / A;
      return {
        b0: (1 + alpha * A) / a0,
        b1: (-2 * cw) / a0,
        b2: (1 - alpha * A) / a0,
        a1: (-2 * cw) / a0,
        a2: (1 - alpha / A) / a0,
      };
    };
    const isBoy = options.voice === "boy";
    const st = Array.from({ length: 8 }, () => [0, 0, 0, 0]);
    const cH2Rel = isBoy ? makePeaking(455, 2.2, 3.6) : makePeaking(540, 2.2, -0.5);
    const cThroat = isBoy ? makePeaking(1280, 2.0, 0.0) : makePeaking(1280, 2.0, -1.0);
    const cRing = isBoy ? makePeaking(1760, 2.2, 3.2) : makePeaking(1760, 2.4, 1.0);
    const cSpark = isBoy ? makePeaking(3400, 1.8, -2.4) : makePeaking(3150, 1.8, 1.4);
    const cSilk = isBoy ? makePeaking(5420, 2.0, 2.5) : makePeaking(5450, 1.9, 0.0);
    const cAirGloss = isBoy ? makePeaking(9200, 1.5, 0.0) : makePeaking(9200, 1.5, 0.0);
    let voicedMix = 0;
    for (let i = 0; i < nFrames; i++) {
      const s0 = i * hopSmp;
      const s1 = Math.min(pcm.length, s0 + hopSmp);
      const targetMix = frameF0[i] > 0 ? 1.0 : 0.55;
      const tSec = (i * hopSmp) / sr;
      const fcDip1 = 4520 + 180 * Math.sin(TWO_PI * 0.72 * tSec);
      const fcDip2 = 7200 + 180 * Math.cos(TWO_PI * 0.54 * tSec + 1.1);
      const coeffs = [
        cH2Rel,
        cThroat,
        cRing,
        cSpark,
        makePeaking(fcDip1, 4.2, -3.5),
        cSilk,
        makePeaking(fcDip2, 3.6, -7.5),
        cAirGloss,
      ];
      for (let k = s0; k < s1; k++) {
        voicedMix += 0.015 * (targetMix - voicedMix);
        const x0 = pcm[k];
        let y = x0;
        for (let b = 0; b < 8; b++) {
          const c = coeffs[b];
          const s = st[b];
          const out = c.b0 * y + c.b1 * s[0] + c.b2 * s[1] - c.a1 * s[2] - c.a2 * s[3];
          s[1] = s[0]; s[0] = y; s[3] = s[2]; s[2] = out;
          y = out;
        }
        pcm[k] = x0 + voicedMix * (y - x0);
      }
    }
  }

  // Gentle, uncompressed real-demon speaking loudness (~-32 dBFS RMS / ~-29 dBFS ActiveRMS, zero tanh!)
  if (options.normalize !== false) {
    let peak = 0;
    let sumSq = 0;
    for (let i = 0; i < pcm.length; i++) {
      const a = Math.abs(pcm[i]);
      if (a > peak) peak = a;
      sumSq += pcm[i] * pcm[i];
    }
    const rms = pcm.length > 0 ? Math.sqrt(sumSq / pcm.length) : 0;
    if (peak > 1e-6 && rms > 1e-6) {
      const targetRms = 0.025; // ~-32.0 dBFS RMS matching real demon (-33.9 dBFS full / -35.4 dBFS kurikuri)
      const gain = Math.min(targetRms / rms, 0.28 / peak, 2.5);
      const scaled = new Float32Array(pcm.length);
      for (let i = 0; i < pcm.length; i++) {
        scaled[i] = pcm[i] * gain;
      }
      pcm = scaled;
    }
  }

  const wav = encodeRiffWav16(pcm, sr);
  return { pcm, sr, wav };
}

/**
 * One-shot text -> KOE1 + PCM + WAV synthesis for `demon`.
 */
export function synthesizeDemon(text, options = {}) {
  const resolved = resolveDemon(text, options);
  const rendered = renderDemon(resolved.koe, {
    sampleRate: options.sampleRate ?? 48000,
    normalize: options.normalize !== false,
    voice: resolved.params.voice,
  });
  return {
    ...resolved,
    ...rendered,
  };
}
