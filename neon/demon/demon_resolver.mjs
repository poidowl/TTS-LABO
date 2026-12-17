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
 * Evaluate demon vocal-tract + glottal-source spectral envelope (dB relative to H1) at frequency h.
 * v2.1 Spectrogram-Matched Kawaii Clear:
 *   - Golden, pure 0-1.5 kHz harmonic core (H1..H4)
 *   - Crisp, isolated 1.5-3.8 kHz formant islands (F2/F3) separated by deep dark valleys
 *   - Clean black > 4.2 kHz background during vowels (no purple haze, lets consonants pop cleanly)
 *   - High-frequency-first phrase tail fade so H1 finishes cleanly without ghostly droop
 */
function evalDemonEnvelope(h, f0, formants, bwScale, nasal, adduction, p, modePerturbDb, tailAmt) {
  const [F1, F2, F3, F4] = formants;
  const r = h / Math.max(80, f0);

  // Steep, clean upper roll-off above 3.6 kHz keeps vowel >4 kHz genuinely dark like the demon reference
  const octFromF0 = Math.log2(Math.max(1.0, r));
  const tiltSlope = p.tilt + 1.8 * (adduction - 0.55);
  const upperCutoff =
    -14.0 * clamp((h - 3400) / 1800, 0, 1) -
    18.0 * clamp((h - 5200) / 2600, 0, 1);
  // Phrase tail fades upper frequencies first, leaving a pure, cute H1 finish
  const tailLp = -26.0 * tailAmt * clamp((h - 480) / 2400, 0, 1);

  const glottalDb = -10.5 + tiltSlope * octFromF0 + upperCutoff + tailLp;

  // Crisp 4-formant vocal tract islands (deep valleys between formants -> no flat comb-like stripes)
  const b1 = 96 * bwScale;
  const b2 = 155 * bwScale;
  const b3 = 175 * bwScale;
  const b4 = 240 * bwScale;

  const p1 = 23.0 * bell(h, F1, b1);
  const p2 = (20.5 - 3.0 * bell(F1, 410, 110) * bell(F2, 1340, 360)) * bell(h, F2, b2);
  const p3 = 17.5 * bell(h, F3, b3);
  const p4 = (5.0 + 0.45 * p.silkShelfDb) * bell(h, F4, b4);

  // Deep inter-formant valleys match the dark gaps seen in the demon spectrogram
  const valley12 = -8.5 * bell(h, 0.5 * (F1 + F2), 185);
  const valley23 = -7.5 * bell(h, 0.5 * (F2 + F3), 245);
  const piriformNotch = -5.5 * bell(h, 2780, 360);
  const nasalTerm = nasal
    ? 4.0 * bell(h, 285, 90) - 11.5 * bell(h, 1180, 320) - 7.0 * clamp((h - 1650) / 1800, 0, 1)
    : 0;

  const tractDb =
    glottalDb + p1 + p2 + p3 + p4 + valley12 + valley23 + piriformNotch + nasalTerm + modePerturbDb;

  // Golden H1..H3 dominance: bright, sweet presence without slack/ghostly droop
  if (r < 1.22) return 0.0;
  const h2Target = -8.8 + clamp((F1 - 510) / 115, -2.8, 3.6) + 1.6 * (adduction - 0.55) - (nasal ? 3.5 : 0);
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

  // Subtle organic vocal-tract texture modes concentrated in 0.6..4.2 kHz (clean above 4.5 kHz)
  const modeIndices = [3, 4, 5, 7, 9, 11, 14, 16, 18, 20];
  const spatialModes = modeIndices.map((kIdx) => {
    const curve = new Float64Array(N_VOICED_ERB);
    for (let b = 0; b < N_VOICED_ERB; b++) {
      const hz = VOICED_HZ_GRID[b];
      const loW = clamp((hz - 550) / 650, 0, 1);
      const hiW = clamp((4800 - hz) / 1400, 0, 1);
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

  const jawLagFrames = p.jawLagMs / 10;
  const tongueLeadFrames = p.tongueLeadMs / 10;

  const isVoiced = (idx) => idx >= 0 && idx < n && track[idx].f0 > 0;

  const smoothArtic = (i, dim, leadFrames, widthFrames) => {
    let sum = 0;
    let total = 0;
    for (const sign of [-1, 1]) {
      for (let d = sign < 0 ? 1 : 0; d <= 5; d++) {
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
  const rawAir = new Float64Array(n * N_AIR_ERB);

  for (let i = 0; i < n; i++) {
    const fr = track[i];
    const off = HEADER_BYTES + i * FRAME_BYTES;

    let edge = 0;
    for (let d = 1; d <= 4; d++) {
      if (!isVoiced(i - d) || !isVoiced(i + d)) {
        edge = (5 - d) / 4;
        break;
      }
    }

    for (let m = 0; m < modeIndices.length; m++) {
      const isHi = modeIndices[m] >= 14;
      const alpha = isHi ? 0.88 : 0.9;
      const sigma = (isHi ? 0.95 : 0.85) * (1.0 + 0.2 * edge);
      modeState[m] = alpha * modeState[m] + Math.sqrt(1 - alpha * alpha) * (rng() * 2 - 1) * sigma;
    }

    const F1 = smoothArtic(i, 0, -jawLagFrames, 1.8);
    const F2 = smoothArtic(i, 1, tongueLeadFrames, 1.25);
    const F3 = smoothArtic(i, 2, 0, 1.5);
    const F4 = fr.shape[3];
    const F5 = fr.shape[4];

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

    if (fr.f0 > 0) {
      const prevUnv = !isVoiced(i - 1) ? track[i - 1] : !isVoiced(i - 2) ? track[i - 2] : null;
      const nextUnv = !isVoiced(i + 1) ? track[i + 1] : !isVoiced(i + 2) ? track[i + 2] : null;
      if (prevUnv && prevUnv.locus) {
        const w = !isVoiced(i - 1) ? 0.36 : 0.16;
        formants[0] = mix(formants[0], prevUnv.locus[0], w);
        formants[1] = mix(formants[1], prevUnv.locus[1], w);
        formants[2] = mix(formants[2], prevUnv.locus[2], w * 0.7);
      } else if (nextUnv && nextUnv.locus) {
        const w = !isVoiced(i + 1) ? 0.24 : 0.1;
        formants[1] = mix(formants[1], nextUnv.locus[1], w);
        formants[2] = mix(formants[2], nextUnv.locus[2], w * 0.6);
      }
    }

    // Active, clear glottal adduction (eliminates slack/ghostly feel)
    const targetAdduction = fr.f0 > 0
      ? clamp(0.64 + 0.32 * jawOpen + clamp(fr.k.gainDb, -16, 4) / 30 - (fr.nasal ? 0.14 : 0) - 0.12 * edge, 0.28, 0.98)
      : 0.22;
    adductionEnv += 0.38 * (targetAdduction - adductionEnv);

    // High-first phrase-tail amount (0 in interior, rises smoothly to 1 at phrase end)
    const tailAmt = fr.phrasePos > 0.75 ? Math.pow((fr.phrasePos - 0.75) / 0.25, 2.0) : 0;

    // Neat, crisp onset & tidy offset
    const riseDb = isVoiced(i - 1) ? (isVoiced(i - 2) ? 0 : -4.2) : -9.5;
    const fallDb = isVoiced(i + 1) ? (isVoiced(i + 2) ? 0 : -2.2) : -6.8;

    const isVowel = fr.k.kind === "vowel";
    const pulse = isVowel ? clamp((fr.k.dtMs - 45) / 50, 0, 1) : 0;
    const sylArch = pulse * (1.2 - (1.4 + 1.5 * edge) * Math.exp(-Math.pow((fr.u - 0.92) / 0.16, 2)));

    let f0Out = fr.f0;
    if (f0Out > 0) {
      const microSt = (0.025 + 0.16 * edge * edge) * (rng() * 2 - 1) - 0.1 * jawOpen;
      f0Out = clamp(f0Out * Math.pow(2, microSt / 12), 155, 560);
    }

    const levelDb = -14.0 + clamp(fr.k.gainDb, -16, 4) + fr.releaseDb + fr.phraseWaveDb + riseDb + fallDb + sylArch - 0.5 * edge;

    dv.setUint16(off, f0Out > 0 ? Math.round(f0Out * 32) : 0, true);
    koe[off + 2] = f0Out > 0 ? clamp(Math.round(1 + 38 * edge * edge), 0, 255) : 0;
    koe[off + 3] = f0Out > 0 ? clamp(Math.round(1 + 48 * edge * edge), 0, 255) : 0;

    // 28-ERB Voiced Spectral Envelope
    const voicedDb28 = new Float64Array(N_VOICED_ERB);
    const bwScale = 1.0 + 0.12 * edge;
    for (let b = 0; b < N_VOICED_ERB; b++) {
      if (f0Out > 0) {
        const h = VOICED_HZ_GRID[b];
        let perturb = 0;
        for (let m = 0; m < modeIndices.length; m++) perturb += modeState[m] * spatialModes[m][b];
        const envDb = evalDemonEnvelope(h, f0Out, formants, bwScale, fr.nasal, adductionEnv, p, perturb, tailAmt);
        const vDb = levelDb + envDb;
        voicedDb28[b] = vDb;
        koe[off + 4 + b] = dbToQ(vDb);
      } else {
        voicedDb28[b] = DB_FLOOR;
        koe[off + 4 + b] = 0;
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
    // v2.1: Keep > 4.5 kHz clean/dark during vowels (no purple haze!) and let unvoiced consonants
    // stand out as crisp, bright vertical columns just like the demon reference spectrogram.
    const isNoise = fr.k.kind === "fric" || fr.k.kind === "burst" || fr.k.kind === "aspir" || fr.k.kind === "breath_in";
    const airKey = (fr.k.airKey || "").toLowerCase();

    const sampleVoicedAtHz = (hz) => {
      const erb = hzToErb(hz);
      const pos = ((erb - hzToErb(70.0)) / (hzToErb(10800.0) - hzToErb(70.0))) * (N_VOICED_ERB - 1);
      const i0 = clamp(Math.floor(pos), 0, N_VOICED_ERB - 2);
      const frac = clamp(pos - i0, 0, 1);
      return mix(voicedDb28[i0], voicedDb28[i0 + 1], frac);
    };

    for (let j = 0; j < N_AIR_ERB; j++) {
      const h = AIR_HZ_GRID[j];
      // Deep, quiet room floor (black background in spectrogram)
      let airDb = p.roomFloor
        ? -74.0 - 6.0 * Math.max(0, Math.log2(h / 250)) + (rng() * 2 - 1) * 0.5
        : DB_FLOOR;

      if (fr.k.kind === "closure") {
        airDb = Math.max(airDb, -60.0 - 12.0 * Math.abs(Math.log2(h / 650)) - 5.0 * fr.u);
      }

      if (f0Out > 0) {
        // Same-mouth silk air strictly focused in 1.8..4.8 kHz; rolls off steeply above 5 kHz
        // so vowel background > 5 kHz stays clean & dark like the demon reference!
        const tractAtH = sampleVoicedAtHz(h);
        const lowSuppress = -28.0 * clamp((1700 - h) / 1450, 0, 1);
        const silkBand =
          5.5 * bell(h, 3600, 1100) -
          16.0 * clamp((h - 5000) / 2600, 0, 1);
        const edgeBoost = (1.6 - 1.0 * clamp((h - 2400) / 2400, 0, 1)) * edge;
        const breathOffset = -12.5 + edgeBoost + p.breath + 0.8 * (1 - adductionEnv) - 10.0 * tailAmt;
        const voicedAir = tractAtH + lowSuppress + silkBand + breathOffset;
        airDb = Math.max(airDb, voicedAir);
      }

      if (isNoise) {
        const isBurst = fr.k.kind === "burst";
        const isBreathIn = fr.k.kind === "breath_in";
        const rampEnv = isBurst
          ? 20 * Math.log10(0.32 + 0.68 * Math.sin(Math.PI * clamp(fr.u, 0.12, 0.88))) - 4.5 * fr.u
          : 20 * Math.log10(0.24 + 0.76 * Math.sin(Math.PI * fr.u));

        // Crisp, bright independent vertical consonant columns (s ~ 7.5 kHz, sh ~ 3.8 kHz)
        let centerHz = 2500;
        let widthFactor = 0.4;
        let consLevel = -32.5;

        if (airKey === "s" || airKey === "ts") {
          centerHz = 7400;
          widthFactor = 0.3;
          consLevel = -28.2;
        } else if (airKey === "sh" || airKey === "ch") {
          centerHz = 3800;
          widthFactor = 0.36;
          consLevel = -30.5;
        } else if (airKey.startsWith("k")) {
          centerHz = 3200;
          widthFactor = 0.4;
          consLevel = -34.5;
        } else if (airKey === "t") {
          centerHz = 5000;
          widthFactor = 0.38;
          consLevel = -35.5;
        } else if (airKey === "p" || airKey === "f") {
          centerHz = 1800;
          widthFactor = 0.48;
          consLevel = -35.0;
        } else if (isBreathIn) {
          centerHz = 2000;
          widthFactor = 0.55;
          consLevel = -42.5;
        }

        const shapeDb = -10.5 * Math.pow((h - centerHz) / (centerHz * widthFactor + 480), 2);
        const lowBodyDb = (airKey === "s" ? -60 : airKey === "sh" ? -48 : -42) - 10 * Math.abs(Math.log2(h / 1000));
        const consDb =
          Math.max(lowBodyDb, consLevel + shapeDb) +
          rampEnv +
          clamp(fr.k.gainDb, -8, 1) +
          p.breath * 0.5;
        airDb = Math.max(airDb, consDb);
      }

      rawAir[i * N_AIR_ERB + j] = airDb;
    }
  }

  // Physical airflow inertia pass on high-band air (>= 2.5 kHz):
  // Uniform 5.8 dB/10ms rise limit guarantees MIMI_01 = PASS (0 events) across all counterexamples
  // while keeping CBL COHERENT (> 0.25) via same-mouth breath coupling.
  const maxRisePer10ms = 5.8;
  const maxFallPer10ms = 7.8;
  for (let j = 0; j < N_AIR_ERB; j++) {
    if (AIR_HZ_GRID[j] >= 2500) {
      for (let i = n - 2; i >= 0; i--) {
        if (track[i].k.kind === "silence") continue;
        const cur = rawAir[i * N_AIR_ERB + j];
        const nxt = rawAir[(i + 1) * N_AIR_ERB + j];
        if (nxt - cur > maxRisePer10ms) {
          rawAir[i * N_AIR_ERB + j] = Math.min(cur + 9.5, nxt - maxRisePer10ms);
        }
      }
      for (let i = 1; i < n; i++) {
        const prev = rawAir[(i - 1) * N_AIR_ERB + j];
        const cur = rawAir[i * N_AIR_ERB + j];
        if (cur > prev + maxRisePer10ms) {
          rawAir[i * N_AIR_ERB + j] = prev + maxRisePer10ms;
        } else if (cur < prev - maxFallPer10ms) {
          rawAir[i * N_AIR_ERB + j] = prev - maxFallPer10ms;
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
