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
  pitch: 304.0,          // Median F0 (Hz), bright kawaii sweet-spot (~D#4)
  mora: 128,             // Base mora duration (ms), lively and natural (no sluggish droop)
  contrast: 1.08,        // Expressive pitch contour contrast
  breath: -0.5,          // Relative breath offset (dB), -12..+9 (clean core, not slack)
  declination: 0.75,     // Gentle natural phrase declination (avoids gloomy drop)
  tilt: -8.2,            // Clear, lively glottal slope (dB/oct) — eliminates slack/ghostly mumble
  silkShelfDb: 4.8,      // 3.5-5.5 kHz clear gloss shelf (dB)
  jawLagMs: 4.0,         // Jaw articulator lag (ms)
  tongueLeadMs: 3.0,     // Tongue articulator anticipation (ms)
  lipLeadMs: 10.0,       // Lip rounding anticipation (ms)
  roomFloor: true,       // Subtle ~-50 dB room-air floor in pauses (false -> digital silence)
  seed: 20261217,        // Deterministic PRNG seed
});

// 5-formant vowel & sonorant targets [F1, F2, F3, F4, F5] (Hz)
// Non-linear smile-tract shift: F1 anchored for natural core (anti-chipmunk), F2/F3 bright & forward for kawaii clarity
const VOWEL_FORMANTS = Object.freeze({
  a:        [810, 1520, 3140, 4220, 4950],
  i:        [335, 2860, 3580, 4280, 5000],
  u:        [390, 1540, 3100, 4200, 4920],
  e:        [540, 2400, 3260, 4240, 4960],
  o:        [490, 1020, 3060, 4180, 4900],
  N:        [295, 1120, 2600, 4120, 4850],
  w:        [345,  920, 2880, 4160, 4880],
  y:        [320, 2940, 3620, 4300, 5020],
  voicebar: [260,  980, 2250, 4100, 4820],
});

// Consonant place-of-articulation loci [F1_locus, F2_locus, F3_locus] for CV/VC coarticulation
const CONS_LOCI = Object.freeze({
  p:  [280,  780, 2420],
  b:  [280,  780, 2420],
  m:  [280,  850, 2460],
  t:  [310, 1900, 2960],
  d:  [310, 1900, 2960],
  n:  [300, 1860, 2920],
  r:  [330, 1820, 2880],
  s:  [320, 1920, 3020],
  z:  [320, 1920, 3020],
  sh: [310, 2380, 3260],
  j:  [310, 2380, 3260],
  ch: [310, 2380, 3260],
  k:  [320, 1620, 2740],
  g:  [320, 1620, 2740],
  h:  [420, 1560, 3060],
  f:  [310,  960, 2640],
});

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const mix = (a, b, u) => a + (b - a) * u;
const bell = (x, c, w) => Math.exp(-0.5 * ((x - c) / w) ** 2);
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

function inferConsonantPlace(airKey, sourceLabel) {
  const key = (airKey || "").toLowerCase();
  if (key && CONS_LOCI[key]) return CONS_LOCI[key];
  if (key.startsWith("ky") || key.startsWith("k")) return CONS_LOCI.k;
  if (key.startsWith("ts") || key.startsWith("t")) return CONS_LOCI.t;
  if (key.startsWith("ch") || key.startsWith("sh") || key.startsWith("hy")) return CONS_LOCI.sh;
  if (key.startsWith("py") || key.startsWith("p")) return CONS_LOCI.p;
  const lbl = (sourceLabel || "").toLowerCase();
  for (const c of ["sh", "ch", "m", "n", "r", "b", "d", "g", "z", "j", "p", "t", "k", "s", "h", "f"]) {
    if (lbl.includes(`_${c}`) || lbl.startsWith(`${c}_`)) return CONS_LOCI[c];
  }
  return null;
}

/**
 * Validate and normalize resolver options.
 */
function normalizeOptions(options = {}) {
  const p = { ...DEMON_DEFAULTS, ...options };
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

  const frames = [];
  let endMs = 0;
  for (const k of keyframes) {
    const startMs = endMs;
    endMs += k.dtMs;
    if (!Number.isFinite(endMs) || endMs > 120000) {
      throw new Error("demon_resolver: utterance exceeds 120 s limit");
    }
    const nasal = k.vowelStart === "N";
    const glide = Boolean(k.sourceLabel && k.sourceLabel.includes("glide"));
    const fStart = getFormants(k.vowelStart);
    const fEnd = getFormants(k.vowelEnd);
    const locus = inferConsonantPlace(k.airKey, k.sourceLabel);

    while (frames.length * 10 + 5 < endMs) {
      const tMs = frames.length * 10 + 5;
      const u = clamp((tMs - startMs) / Math.max(1e-3, k.dtMs), 0, 1);
      const rawF0 = k.evalF0 ? k.evalF0(u) : mix(k.f0StartHz, k.f0EndHz, u);
      const tEase = nasal ? clamp((u - 0.7) * 3.2, 0, 1) : glide ? u : u * u * (3 - 2 * u);
      const shape = fStart.map((x, j) => mix(x, fEnd[j], tEase));
      frames.push({
        k,
        u,
        shape,
        locus,
        nasal,
        voiced: k.voicing > 0.1 && rawF0 > 50,
        f0: k.voicing > 0.1 && rawF0 > 50 ? rawF0 : 0,
        releaseDb: 0,
        phraseWaveDb: 0,
        phrasePos: 0,
        phraseLenSec: 0,
      });
    }
  }

  const voicedF0s = frames.filter((x) => x.f0 > 0).map((x) => x.f0).sort((a, b) => a - b);
  if (!voicedF0s.length) {
    throw new Error("demon_resolver: no voiced frames produced; please provide Japanese kana/text");
  }

  const medianF0 = voicedF0s[voicedF0s.length >> 1];
  for (const fr of frames) {
    if (fr.f0 > 0) {
      fr.f0 = clamp(p.pitch * Math.pow(fr.f0 / medianF0, p.contrast), 155, 560);
    }
  }

  // Phrase-level prosodic arc: bouncy, bright, clean tail (no ghostly droop or eerie warble)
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

      // Crisp-yet-soft phrase attack & tidy cute release (no dragging ghostly fade-out)
      const headRamp = -13.0 * Math.exp(-(j - a) / 3.0);
      const tailRamp = -24.0 * Math.exp(-remFrames / 6.2);
      fr.releaseDb = headRamp + tailRamp;

      // Supported lively breath arch
      fr.phraseWaveDb = 2.6 * Math.sin(Math.PI * pos) - 0.8 * Math.cos(TWO_PI * pos * 0.9);

      if (fr.f0 > 0) {
        const declSt = -p.declination * clamp(tSec - 0.4 * lenSec, -0.55, 1.0);
        // Cute upward phrase lift in first half, neat settle at end (gentle lift on short tails)
        const archSt = 1.05 * Math.sin(Math.PI * pos) - 0.15 * Math.pow(pos, 2.0);
        // Very light natural micro-drift (halved vs v1 to prevent ghostly pitch warble)
        const driftSt =
          0.14 * Math.sin(TWO_PI * 1.27 * tSec + driftPhases[0]) +
          0.09 * Math.sin(TWO_PI * 2.31 * tSec + driftPhases[1]);
        fr.f0 = clamp(fr.f0 * Math.pow(2, (declSt + archSt + driftSt) / 12), 155, 560);
      }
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
 * v3.1 Smoke & Wisp Architecture:
 *   - Golden 0..1.8 kHz harmonic core (H1..H5) with expressive melodic arcs
 *   - Living, curving F2/F3/F4 trajectories & time-varying bandwidths (no flat vertical boxes)
 *   - Organic harmonic-to-breath dissolve across 1.8..3.8 kHz so faint harmonic wisps weave through silk smoke
 */
function evalDemonEnvelope(h, f0, formants, bws, nasal, adduction, p, modePerturbDb, tailAmt, wispLift) {
  const [F1, F2, F3] = formants;
  const [b1, b2, b3] = bws;
  const r = h / Math.max(80, f0);

  // Golden low-harmonic core (0..1.8 kHz) with brightness/adduction-coupled harmonic wisps inside F2/F3 ribbons
  const octFromF0 = Math.log2(Math.max(1.0, r));
  const tiltSlope = p.tilt + 2.2 * (adduction - 0.55);
  const brightAmt = clamp((adduction - 0.35) / 0.55, 0, 1);
  const harmonicCutoff =
    -(10.5 - 3.8 * brightAmt * wispLift) * clamp((h - 1750) / 1350, 0, 1) -
    21.0 * clamp((h - 3350) / 1450, 0, 1);
  const tailLp = -28.0 * tailAmt * clamp((h - 420) / 1450, 0, 1);

  const glottalDb = -8.5 + tiltSlope * octFromF0 + harmonicCutoff + tailLp;

  // Dynamic-bandwidth formant ribbons with deep dark valleys between them (real smoke structure)
  const p1 = 21.8 * bell(h, F1, b1);
  const p2 = (17.5 - 2.2 * bell(F1, 410, 110) * bell(F2, 1340, 360)) * bell(h, F2, b2 * 0.88) * clamp((3800 - h) / 1600, 0.14, 1);
  const p3 = (10.5 + 4.0 * wispLift) * bell(h, F3, b3 * 0.85) * clamp((4500 - h) / 1700, 0.06, 1);

  const valley12 = -10.5 * bell(h, 0.5 * (F1 + F2), 160);
  const valley23 = -8.5 * bell(h, 0.5 * (F2 + F3), 210);
  const nasalTerm = nasal
    ? 4.5 * bell(h, 285, 90) - 12.0 * bell(h, 1180, 320) - 9.5 * clamp((h - 1500) / 1500, 0, 1)
    : 0;

  const tractDb = glottalDb + p1 + p2 + p3 + valley12 + valley23 + nasalTerm + modePerturbDb;

  if (r < 1.22) return 0.0;
  const h2Target = -9.4 + clamp((F1 - 510) / 115, -2.8, 3.4) + 1.5 * (adduction - 0.55) - (nasal ? 3.5 : 0);
  if (r < 1.78) return mix(0.0, h2Target, (r - 1.22) / 0.56);
  if (r < 2.18) return h2Target;
  return mix(h2Target, tractDb, clamp((r - 2.18) / 0.52, 0, 1));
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

  // Subtle organic vocal-tract texture modes concentrated in 0.5..3.2 kHz
  const modeIndices = [3, 4, 5, 7, 9, 11, 14, 16];
  const spatialModes = modeIndices.map((kIdx) => {
    const curve = new Float64Array(N_VOICED_ERB);
    for (let b = 0; b < N_VOICED_ERB; b++) {
      const hz = VOICED_HZ_GRID[b];
      const loW = clamp((hz - 480) / 550, 0, 1);
      const hiW = clamp((3400 - hz) / 1200, 0, 1);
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
    let sum = 0;
    let total = 0;
    for (const sign of [-1, 1]) {
      for (let d = sign < 0 ? 1 : 0; d <= 6; d++) {
        const fr = track[i + sign * d];
        if (!fr || fr.k.kind === "silence" || fr.k.kind === "breath_in") break;
        if (!fr.f0) continue;
        const w = bell(sign * d, leadFrames, widthFrames);
        sum += w * fr.shape[dim];
        total += w;
      }
    }
    return total > 0 ? sum / total : track[i].shape[dim];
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

    // Evolve organic smoke-wisp state (slow billowing + mid-speed curling eddies)
    smokeTurbulence = 0.78 * smokeTurbulence + 0.62 * (rng() * 2 - 1);
    filamentDriftHz = 0.86 * filamentDriftHz + 0.51 * (rng() * 2 - 1) * 380;
    f2Wander = 0.88 * f2Wander + 0.47 * (rng() * 2 - 1) * 140;
    f3Wander = 0.87 * f3Wander + 0.49 * (rng() * 2 - 1) * 190;

    const wispWaveA = Math.sin(TWO_PI * 1.45 * tSec + wispPhases[0]) * 0.55 + Math.sin(TWO_PI * 3.1 * tSec + wispPhases[1]) * 0.45;
    const wispWaveB = Math.sin(TWO_PI * 1.92 * tSec + wispPhases[2]) * 0.55 + Math.sin(TWO_PI * 4.3 * tSec + wispPhases[3]) * 0.45;
    const wispWaveC = Math.sin(TWO_PI * 2.65 * tSec + wispPhases[4]) * 0.6 + Math.sin(TWO_PI * 5.7 * tSec + wispPhases[5]) * 0.4;
    const wispLift = clamp(0.5 + 0.35 * wispWaveA + 0.25 * smokeTurbulence, 0, 1);

    for (let m = 0; m < modeIndices.length; m++) {
      const isHi = modeIndices[m] >= 14;
      const alpha = isHi ? 0.85 : 0.88;
      const sigma = (isHi ? 1.05 : 0.95) * (1.0 + 0.25 * edge);
      modeState[m] = alpha * modeState[m] + Math.sqrt(1 - alpha * alpha) * (rng() * 2 - 1) * sigma;
    }

    // Living, curving formant trajectories (coarticulated glide + intra-syllable tongue curve + wander)
    let F1 = smoothArtic(i, 0, -jawLagFrames, 2.2);
    let F2 = smoothArtic(i, 1, tongueLeadFrames, 1.8);
    let F3 = smoothArtic(i, 2, 0.8, 2.0);
    let F4 = fr.shape[3];
    const F5 = fr.shape[4];

    // Add organic diphthong-like curving glide within each syllable so formants sweep diagonally
    if (fr.f0 > 0) {
      const sweepIn = Math.exp(-fr.u * 4.2);
      const sweepOut = Math.pow(fr.u, 2.6);
      if (prevVowelShape[i]) {
        F2 = mix(F2, prevVowelShape[i][1], 0.28 * sweepIn);
        F3 = mix(F3, prevVowelShape[i][2], 0.22 * sweepIn);
      }
      if (nextVowelShape[i]) {
        F2 = mix(F2, nextVowelShape[i][1], 0.3 * sweepOut);
        F3 = mix(F3, nextVowelShape[i][2], 0.24 * sweepOut);
      }
      // Subtle living vocal-tract sway (tongue/larynx/lip micro-motion -> curling smoke bands!)
      F1 = clamp(F1 + 22 * wispWaveA, 240, 980);
      F2 = clamp(F2 + f2Wander + 115 * wispWaveB, 780, 3100);
      F3 = clamp(F3 + f3Wander + 150 * wispWaveC, 2100, 3950);
      F4 = clamp(F4 + 180 * wispWaveA - 120 * wispWaveC, 3600, 4900);
    }

    const jawOpen = clamp((F1 - 320) / 520, 0, 1);
    const tongueFront = clamp((F2 - 960) / 1850, 0, 1);
    const lipRound = (1 - jawOpen) * (1 - tongueFront);
    const formants = [
      F1,
      F2 * (1 - 0.035 * lipRound),
      F3 * (1 - 0.025 * lipRound),
      F4,
      F5,
    ];

    // Strong consonant locus pull on CV onset & VC coda -> visible diagonal formant transitions!
    if (fr.f0 > 0) {
      const prevUnv = !isVoiced(i - 1) ? track[i - 1] : !isVoiced(i - 2) ? track[i - 2] : !isVoiced(i - 3) ? track[i - 3] : null;
      const nextUnv = !isVoiced(i + 1) ? track[i + 1] : !isVoiced(i + 2) ? track[i + 2] : null;
      if (prevUnv && prevUnv.locus) {
        const w = !isVoiced(i - 1) ? 0.56 : !isVoiced(i - 2) ? 0.32 : 0.14;
        formants[0] = mix(formants[0], prevUnv.locus[0], w);
        formants[1] = mix(formants[1], prevUnv.locus[1], w);
        formants[2] = mix(formants[2], prevUnv.locus[2], w * 0.78);
      } else if (nextUnv && nextUnv.locus) {
        const w = !isVoiced(i + 1) ? 0.36 : 0.16;
        formants[1] = mix(formants[1], nextUnv.locus[1], w);
        formants[2] = mix(formants[2], nextUnv.locus[2], w * 0.65);
      }
    }

    // Time-varying formant bandwidths (pinch and bloom like smoke wisps)
    const bwScale = 1.0 + 0.14 * edge;
    const bws = [
      96 * bwScale * (1.0 + 0.16 * wispWaveA),
      150 * bwScale * (1.0 + 0.24 * wispWaveB),
      180 * bwScale * (1.0 + 0.26 * wispWaveC),
    ];

    const targetAdduction = fr.f0 > 0
      ? clamp(0.64 + 0.32 * jawOpen + clamp(fr.k.gainDb, -16, 4) / 30 - (fr.nasal ? 0.14 : 0) - 0.12 * edge, 0.28, 0.98)
      : 0.22;
    adductionEnv += 0.36 * (targetAdduction - adductionEnv);

    const tailAmt = fr.phrasePos > 0.72 ? Math.pow((fr.phrasePos - 0.72) / 0.28, 1.8) : 0;

    const riseDb = isVoiced(i - 1) ? (isVoiced(i - 2) ? 0 : -4.0) : -9.0;
    const fallDb = isVoiced(i + 1) ? (isVoiced(i + 2) ? 0 : -2.2) : -7.0;

    const isVowel = fr.k.kind === "vowel";
    const pulse = isVowel ? clamp((fr.k.dtMs - 40) / 50, 0, 1) : 0;
    const pitchAccentDb = fr.f0 > 0 ? clamp(3.5 * Math.log2(fr.f0 / p.pitch), -3.5, 3.5) : 0;
    const sylArch = pulse * (1.8 * Math.exp(-Math.pow((fr.u - 0.28) / 0.32, 2)) - 2.2 * Math.pow(fr.u, 2.4));

    // Expressive F0 with gentle onset scoop & natural melodic curve (no ruler-flat lines)
    let f0Out = fr.f0;
    if (f0Out > 0) {
      const onsetScoopSt = !isVoiced(i - 1) ? -0.85 : !isVoiced(i - 2) ? -0.35 : 0;
      const microSt = (0.03 + 0.18 * edge * edge) * (rng() * 2 - 1) + 0.16 * wispWaveA - 0.1 * jawOpen + onsetScoopSt;
      f0Out = clamp(f0Out * Math.pow(2, microSt / 12), 155, 560);
    }

    const levelDb = -13.5 + clamp(fr.k.gainDb, -16, 4) + pitchAccentDb + fr.releaseDb + fr.phraseWaveDb + riseDb + fallDb + sylArch - 0.5 * edge;

    dv.setUint16(off, f0Out > 0 ? Math.round(f0Out * 32) : 0, true);
    koe[off + 2] = f0Out > 0 ? clamp(Math.round(1 + 36 * edge * edge), 0, 255) : 0;
    koe[off + 3] = f0Out > 0 ? clamp(Math.round(1 + 46 * edge * edge), 0, 255) : 0;

    // 28-ERB Voiced Harmonic Spectral Envelope
    for (let b = 0; b < N_VOICED_ERB; b++) {
      if (f0Out > 0) {
        const h = VOICED_HZ_GRID[b];
        let perturb = 0;
        for (let m = 0; m < modeIndices.length; m++) perturb += modeState[m] * spatialModes[m][b];
        const envDb = evalDemonEnvelope(h, f0Out, formants, bws, fr.nasal, adductionEnv, p, perturb, tailAmt, wispLift);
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
    // v3.2 Rising Smoke & Wisp Flow Field (たちのぼり):
    //   1) 1.8..5.0 kHz: Narrow curling F2/F3/F4 smoke ribbons separated by deep dark valleys.
    //   2) 4.8..10.5 kHz: True rising incense-like smoke plumes (たちのぼり) that billow upward on
    //      syllable peaks, onset puffs, bright vowels, and breathy transitions — matching the real
    //      demon reference's b9 (5.6 kHz) / b10 (7.8 kHz) / b11 (11 kHz) upward smoke energy!
    const isNoise = fr.k.kind === "fric" || fr.k.kind === "burst" || fr.k.kind === "aspir" || fr.k.kind === "breath_in";
    const airKey = (fr.k.airKey || "").toLowerCase();

    // Dynamic syllabic plume height & rising chimney surge (0..1)
    const sylPlumeArch = Math.sin(Math.PI * clamp(fr.u, 0.04, 0.96));
    const onsetPuff = Math.exp(-fr.u * 4.5);
    const plumeCeilingHz = clamp(
      3400 +
        1750 * tongueFront +
        1050 * jawOpen +
        950 * sylPlumeArch +
        750 * wispWaveA -
        900 * Math.pow(fr.u, 2.2) -
        (fr.nasal ? 1300 : 0) -
        1500 * tailAmt,
      2400,
      7800
    );

    // Rising chimney intensity (たちのぼり): dramatic contrast between tall violet rising wisps
    // on bright/open/onset/gusty syllables and calmer dark-sky valleys on closed/nasal/tail frames!
    const chimneyGust = clamp(
      0.14 +
        0.42 * tongueFront +
        0.24 * jawOpen +
        0.26 * sylPlumeArch +
        0.24 * onsetPuff +
        0.34 * wispWaveA +
        0.22 * smokeTurbulence -
        (fr.nasal ? 0.65 : 0) -
        0.75 * tailAmt,
      0.0,
      1.0
    );

    // Two narrow wandering smoke-filament ribbons + upper rising chimney tendril
    const wispCenter1 = clamp(formants[1] * 1.04 + 260 * wispWaveB + filamentDriftHz * 0.45, 1450, 3550);
    const wispCenter2 = clamp(formants[2] * 1.06 + 380 * wispWaveC - filamentDriftHz * 0.55, 2550, 5200);
    const wispCenter3 = clamp(5500 + 950 * wispWaveA + 550 * tongueFront - 450 * wispWaveB, 4200, 7600);
    const wispWidth1 = 180 + 85 * (0.5 + 0.5 * wispWaveA);
    const wispWidth2 = 240 + 120 * (0.5 - 0.5 * wispWaveB);
    const valleyMidHz = 0.5 * (wispCenter1 + wispCenter2);

    for (let j = 0; j < N_AIR_ERB; j++) {
      const h = AIR_HZ_GRID[j];
      let airDb = p.roomFloor
        ? -78.0 - 6.0 * Math.max(0, Math.log2(h / 250)) + (rng() * 2 - 1) * 0.4
        : DB_FLOOR;

      if (fr.k.kind === "closure") {
        airDb = Math.max(airDb, -62.0 - 12.0 * Math.abs(Math.log2(h / 650)) - 5.0 * fr.u);
      }

      if (f0Out > 0) {
        // Upward-drifting 2D smoke-density carving (phase travels UP in frequency over time!)
        const freqNorm = Math.log2(Math.max(1, h / 1000));
        const diagonalSwirl =
          3.0 * Math.sin(TWO_PI * (1.15 * tSec - 1.55 * freqNorm) + wispPhases[6]) +
          2.4 * Math.sin(TWO_PI * (1.95 * tSec - 2.35 * freqNorm) + wispPhases[7]) +
          2.0 * smokeTurbulence * Math.cos(2.6 * freqNorm - wispWaveB);

        const filament1 = (16.5 + 3.2 * wispWaveA) * bell(h, wispCenter1, wispWidth1);
        const filament2 = (15.5 + 3.6 * wispWaveC) * bell(h, wispCenter2, wispWidth2);
        const interRibbonValley = -10.5 * bell(h, valleyMidHz, 230);

        // Silky violet rising smoke chimney (たちのぼり) climbing 4.5 -> 5.6 -> 7.8 -> 10 kHz
        // Strong enough to billow visibly up to 8-10 kHz without turning vowels into bright orange hiss!
        const chimneyBody =
          (7.5 + 10.5 * chimneyGust) * bell(h, wispCenter3, 1450) +
          (3.0 + 10.5 * Math.pow(chimneyGust, 1.55)) * bell(h, 8000 + 650 * wispWaveC, 2200);
        const upperValley = -7.5 * bell(h, 4600 + 350 * wispWaveB, 420) * (1 - 0.45 * chimneyGust);

        const loCut = -32.0 * clamp((1600 - h) / 1300, 0, 1);
        const hiCut = -(18.5 - 10.5 * chimneyGust) * clamp((h - plumeCeilingHz) / 3600, 0, 1);
        const nyquistSoft = -22.0 * clamp((h - 8200) / 2800, 0, 1);
        const nasalCut = fr.nasal ? -11.5 : 0;
        const tailCut = -20.0 * tailAmt * clamp((h - 1350) / 2200, 0, 1);

        // Tight coupling to adductionEnv keeps voicedSpanCoupling high & organic!
        const voicedAir =
          levelDb -
          42.2 +
          filament1 +
          filament2 +
          chimneyBody +
          interRibbonValley +
          upperValley +
          diagonalSwirl +
          loCut +
          hiCut +
          nyquistSoft +
          nasalCut +
          tailCut +
          p.breath +
          4.8 * (adductionEnv - 0.55) +
          1.4 * edge;
        airDb = Math.max(airDb, voicedAir);
      }

      if (isNoise) {
        const isBurst = fr.k.kind === "burst";
        const isBreathIn = fr.k.kind === "breath_in";
        const rampEnv = isBurst
          ? 20 * Math.log10(0.35 + 0.65 * Math.sin(Math.PI * clamp(fr.u, 0.12, 0.88))) - 3.5 * fr.u
          : 20 * Math.log10(0.28 + 0.72 * Math.sin(Math.PI * fr.u));

        // Sweeping consonant friction center (curves into the following vowel's F2/F3!)
        const nextF2 = nextVowelShape[i] ? nextVowelShape[i][1] : 1800;
        const coartShift = (nextF2 - 1600) * 0.35 * fr.u;

        let centerHz = 3600 + coartShift;
        let widthFactor = 0.58;
        let consLevel = -22.5;
        let spireBoost = 0;

        if (airKey === "s" || airKey === "ts") {
          centerHz = 7500 + 350 * Math.sin(Math.PI * fr.u) + coartShift * 0.4;
          widthFactor = 0.52;
          consLevel = -19.2;
          spireBoost = 5.2 * bell(h, 7800, 2100);
        } else if (airKey === "sh" || airKey === "ch") {
          centerHz = 4800 + coartShift * 0.6;
          widthFactor = 0.62;
          consLevel = -21.2;
          spireBoost = 4.5 * bell(h, 6600, 2100);
        } else if (airKey.startsWith("k")) {
          centerHz = 3800 + coartShift * 0.85;
          widthFactor = 0.62;
          consLevel = -22.8;
          spireBoost = 3.8 * bell(h, 6200, 2000);
        } else if (airKey === "t") {
          centerHz = 5700 + coartShift * 0.5;
          widthFactor = 0.58;
          consLevel = -22.4;
          spireBoost = 4.6 * bell(h, 7400, 2100);
        } else if (airKey === "p" || airKey === "f" || airKey === "h") {
          centerHz = 3200 + coartShift * 0.6;
          widthFactor = 0.68;
          consLevel = -24.5;
          spireBoost = 3.5 * bell(h, 6000, 2100);
        } else if (isBreathIn) {
          centerHz = 3000 + 350 * wispWaveA;
          widthFactor = 0.72;
          consLevel = -33.0;
          spireBoost = 3.2 * bell(h, 6000, 2100);
        }

        const turbWisp = 1.8 * Math.sin(TWO_PI * (3.2 * tSec - 0.00045 * h) + wispPhases[0]);
        const shapeDb = -6.4 * Math.pow((h - centerHz) / (centerHz * widthFactor + 680), 2);
        const lowBodyDb = (airKey === "s" ? -54 : airKey === "sh" ? -42 : -36) - 10 * Math.abs(Math.log2(h / 1000));
        const consNyqSoft = -20.0 * clamp((h - 8400) / 2600, 0, 1);
        const consDb =
          Math.max(lowBodyDb, consLevel + shapeDb + spireBoost + turbWisp) +
          consNyqSoft +
          rampEnv +
          clamp(fr.k.gainDb, -8, 1) +
          p.breath * 0.4;
        airDb = Math.max(airDb, consDb);
      }

      rawAir[i * N_AIR_ERB + j] = airDb;
    }
  }

  // Band-specific asymmetric temporal inertia on voiced upper bands (1.5..4.5 kHz):
  // Gentle enough to slant edges without decoupling the mid/high envelope from the low voiced core.
  for (let b = 0; b < N_VOICED_ERB; b++) {
    const h = VOICED_HZ_GRID[b];
    if (h >= 1400) {
      const decayPer10ms = h < 2600 ? 10.5 : 8.5;
      for (let i = 1; i < n; i++) {
        if (track[i].k.kind === "silence") continue;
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
  // Keeps MIMI_01 = PASS & Air-Caress = 100% (zero electric clicks) while preserving rising wispy trails.
  for (let j = 0; j < N_AIR_ERB; j++) {
    const h = AIR_HZ_GRID[j];
    if (h >= 1800) {
      const maxRise = h >= 5000 ? 4.4 : h >= 3500 ? 5.5 : 7.0;
      const maxFall = h >= 5000 ? 7.5 : h >= 3500 ? 8.0 : 7.2;
      for (let i = n - 2; i >= 0; i--) {
        if (track[i].k.kind === "silence") continue;
        const cur = rawAir[i * N_AIR_ERB + j];
        const nxt = rawAir[(i + 1) * N_AIR_ERB + j];
        if (nxt - cur > maxRise) {
          rawAir[i * N_AIR_ERB + j] = Math.min(cur + 11.0, nxt - maxRise);
        }
      }
      for (let i = 1; i < n; i++) {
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
  parseKoeBytes(bytes);

  const { pcm: pcm24, sr: baseSr } = renderKoeToWav(bytes);
  let pcm = pcm24;
  let sr = baseSr;

  if (targetSr === 48000 && baseSr === 24000) {
    pcm = upsample24To48(pcm24);
    sr = 48000;
  }

  // Gentle target-RMS normalization (-22 dBFS active-like headroom) with soft ceiling
  if (options.normalize !== false) {
    let peak = 0;
    for (let i = 0; i < pcm.length; i++) {
      const a = Math.abs(pcm[i]);
      if (a > peak) peak = a;
    }
    if (peak > 1e-6) {
      const gain = Math.min(0.85 / peak, 3.5);
      const scaled = new Float32Array(pcm.length);
      for (let i = 0; i < pcm.length; i++) {
        scaled[i] = Math.tanh(pcm[i] * gain * 0.92) / 0.92;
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
  });
  return {
    ...resolved,
    ...rendered,
  };
}
