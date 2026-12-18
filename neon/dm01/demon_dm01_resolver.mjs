/**
 * neon/dm01/demon_dm01_resolver.mjs
 *
 * Direct Japanese Kana/Text -> Studio DM01 v3 (96 B / 10 ms Parseval HNM demon-locked format) -> 48 kHz PCM.
 *
 * Built directly on `demon`'s measured 69-D physiological HNM phoneme atlas (`DEMON_VOWEL_ATLAS`,
 * `DEMON_CONS_ATLAS`, `DEMON_GLOTTAL_PHASE`):
 *   - 40-band harmonic vocal-tract envelope (150..12,000 Hz) anchored to `demon`'s real measured vowels
 *     with sharp F1/F2/F3 formant articulation, locus coarticulation, and anticipatory lip rounding.
 *   - 28-band Parseval-exact Wagyu residual PSD (150..15,200 Hz) carrying her exact 7.25 kHz piriform
 *     fossa canyon, 9-15.2 kHz studio air revival, and real consonant bursts (`s, sh, t, k_front, k_round, h`).
 *   - Authentic HNR & breath-dissolve micro-dynamics: crystal-clear open vowels (HNR ~20 dB),
 *     short breathy high vowels after voiceless stops, soft intervocalic glides, crisp `/r/` taps,
 *     and `demon`'s signature studio breathy phrase-final dissolve!
 *
 * Zero neural weights. Zero recorded audio. Zero external dependencies.
 */

import { compileKoeScript } from "../../concepts/koe-script/src/koe_script.mjs";
import {
  DM01_SR,
  DM01_HOP,
  DM01_NH,
  DM01_NR,
  DM01_H_CENTERS,
  DM01_R_CENTERS,
  buildDm01Bytes,
  decodeDm01,
  clampDemonF0,
} from "./dm01_codec.mjs";
import {
  DEMON_GLOTTAL_PHASE,
  DEMON_V_MU,
  DEMON_V_LO,
  DEMON_V_HI,
  DEMON_U_MU,
  DEMON_U_LO,
  DEMON_U_HI,
  DEMON_VOWEL_ATLAS,
  DEMON_CONS_ATLAS,
} from "./demon_manifold_pca.mjs";

export const DEMON_DM01_DEFAULTS = Object.freeze({
  pitch: 282.0,
  mora: 132,
  contrast: 1.12,
  declination: 0.90,
  seed: 20260419,
});

// High-teen Japanese female formant targets [F1, F2, F3] (Hz) calibrated to `demon`
const VOWEL_FORMANTS = Object.freeze({
  a:        [ 900, 1580, 2860],
  i:        [ 340, 2940, 3550],
  u:        [ 390, 1980, 2880],
  e:        [ 580, 2660, 3300],
  o:        [ 540, 1180, 2740],
  N:        [ 310, 1400, 2800],
  w:        [ 360, 1080, 2760],
  y:        [ 335, 2900, 3520],
  voicebar: [ 280, 1320, 2750],
});

const CONS_LOCI = Object.freeze({
  p:  [290, 1080, 2880], b:  [290, 1080, 2880], m:  [300, 1160, 2900],
  t:  [310, 2260, 3280], d:  [310, 2260, 3280], n:  [310, 2220, 3240],
  r:  [330, 2140, 3160], s:  [320, 2340, 3300], z:  [320, 2340, 3300],
  sh: [320, 2780, 3480], j:  [320, 2780, 3480], ch: [320, 2780, 3480],
  k:  [320, 2100, 3060], g:  [320, 2100, 3060], h:  [460, 1960, 3240],
  f:  [310, 1180, 2940],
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

function getFormants(v) {
  return VOWEL_FORMANTS[v] || VOWEL_FORMANTS.a;
}

function getVowelAtlasVec(v) {
  if (v === "a" || v === "i" || v === "u" || v === "e" || v === "o" || v === "N") {
    return DEMON_VOWEL_ATLAS[v];
  }
  if (v === "y") return DEMON_VOWEL_ATLAS.i;
  if (v === "w") return DEMON_VOWEL_ATLAS.o;
  if (v === "voicebar") return DEMON_VOWEL_ATLAS.N;
  return DEMON_V_MU;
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

/**
 * Blend two 69-D measured `demon` vowel atlas centroids and articulate crisp F1/F2/F3 formants,
 * lip rounding, nasality, and breathy-tail sheen while staying 100% locked inside `demon`'s studio manifold!
 */
function buildVoicedHnm(atlasStart, atlasEnd, tBlend, f1, f2, f3, lipR, nasal, vbar, isTap, breathBoost) {
  const harmEnv40 = new Float32Array(DM01_NH);
  const resEnv28 = new Float32Array(DM01_NR);

  // 1) 40-band harmonic vocal-tract envelope anchored directly on `demon`'s measured atlas
  //    Avoid double-counting F1/low-F2 (450..1600 Hz already baked into DEMON_VOWEL_ATLAS);
  //    sharpen ONLY upper F2 (>1800 Hz), F3, and 2.2-6.2 kHz studio presence that multi-frame averaging smooths!
  for (let b = 0; b < DM01_NH; b++) {
    const fc = DM01_H_CENTERS[b];
    const base = mix(atlasStart[b], atlasEnd[b], tBlend);
    // Clean up 500-1450 Hz low-mid stacking without touching F0 (<420 Hz) or 1.6-2.2 kHz warmth
    const lowMidTrim = -2.2 * bell(fc, 560, 140) - 4.8 * bell(fc, 1240, 250) * (1 - 0.35 * bell(f1, 900, 180));
    const p1 = f1 > 780 ? 1.8 * bell(fc, f1, 110) : 0;
    const p2Hi = f2 > 1750 ? 7.6 * bell(fc, f2, 165 + 0.08 * f2) : 0;
    const p3 = 6.2 * bell(fc, f3, 220 + 0.08 * f3);
    // Studio vocal-tract presence (1.7-6.5 kHz, crisp stop right before 7.25 kHz piriform canyon!)
    const midWarm = 3.2 * bell(fc, 1880, 310);
    const brightPresence = 9.4 * clamp((fc - 2400) / 1400, 0, 1) * clamp((6700 - fc) / 600, 0, 1);
    const roundCut = -10.5 * Math.pow(lipR, 0.85) * clamp((fc - 1750) / 1150, 0, 1);
    const nCut = nasal ? (-6.5 * bell(fc, 1250, 320) - 8.5 * clamp((fc - 1550) / 1300, 0, 1)) : 0;
    const vbCut = vbar ? -4.5 * clamp((fc - 1200) / 1400, 0, 1) : 0;
    const tapCut = isTap ? -7.5 * clamp((fc - 850) / 1100, 0, 1) : 0;
    const modMask = clamp((fc - 420) / 260, 0, 1);
    const db = base + modMask * (lowMidTrim + p1 + p2Hi + p3 + midWarm + brightPresence + roundCut + nCut + vbCut + tapCut);
    harmEnv40[b] = clamp(db, DEMON_V_LO[b], DEMON_V_HI[b]);
  }

  // 2) 28-band Parseval Wagyu residual PSD (rel resRmsDb) directly from `demon`'s measured vowel atlas!
  //    Automatically carries her exact 7.25 kHz piriform fossa canyon + 9-15.2 kHz studio air!
  const frontness = clamp((f2 - 1400) / 1400, 0, 1);
  for (let b = 0; b < DM01_NR; b++) {
    const fc = DM01_R_CENTERS[b];
    let rv = mix(atlasStart[DM01_NH + b], atlasEnd[DM01_NH + b], tBlend);
    const rF2 = (f2 > 1600 ? 2.6 * bell(fc, f2, 240 + 0.09 * f2) : 0) - 4.5 * lipR * clamp((fc - 2100) / 1600, 0, 1);
    // Organic vowel-coupled studio air bloom (bright on front vowels / breathy tails, clean & velvety on /o, N/)
    const airFactor = (0.15 + 0.45 * frontness + breathBoost) * (nasal ? 0.35 : 1.0);
    const airBloom = airFactor * 3.4 * clamp((fc - 1800) / 1800, 0, 1)
      * (1 - 0.72 * bell(fc, 7300, 750))
      * clamp((16200 - fc) / 2800, 0.35, 1);
    rv = rv + rF2 + airBloom;
    resEnv28[b] = clamp(rv, DEMON_V_LO[DM01_NH + b], DEMON_V_HI[DM01_NH + b]);
  }

  const baseHnrDiff = mix(atlasStart[68], atlasEnd[68], tBlend);
  return { harmEnv40, resEnv28, baseHnrDiff };
}

/**
 * Build a 28-band unvoiced consonant residual PSD from `demon`'s measured `DEMON_CONS_ATLAS`
 * with anticipatory coarticulation toward the upcoming vowel (`nextF2`, `nextLip`).
 */
function buildConsonantRes28(airKey, nextF2, nextLip) {
  const ak = (airKey || "").toLowerCase();
  const out = new Float32Array(DM01_NR);
  let src = DEMON_CONS_ATLAS.h;

  if (ak === "s" || ak === "ts") {
    src = DEMON_CONS_ATLAS.s;
  } else if (ak === "sh" || ak === "ch") {
    src = DEMON_CONS_ATLAS.sh;
  } else if (ak === "t") {
    src = DEMON_CONS_ATLAS.t;
  } else if (ak.startsWith("k")) {
    // Coarticulate `/k/` smoothly between bright `k_front` (き/け/か) and lip-rounded `k_round` (こ/く)!
    const roundW = clamp(nextLip * 1.15 + (nextF2 < 1600 ? 0.35 : 0), 0, 1);
    for (let b = 0; b < DM01_NR; b++) {
      const v = mix(DEMON_CONS_ATLAS.k_front[b], DEMON_CONS_ATLAS.k_round[b], roundW);
      out[b] = clamp(v, DEMON_U_LO[b], DEMON_U_HI[b]);
    }
    return out;
  } else if (ak === "p" || ak === "f") {
    for (let b = 0; b < DM01_NR; b++) {
      const v = mix(DEMON_CONS_ATLAS.h[b], DEMON_CONS_ATLAS.k_round[b], 0.55);
      out[b] = clamp(v, DEMON_U_LO[b], DEMON_U_HI[b]);
    }
    return out;
  } else {
    src = DEMON_CONS_ATLAS.h;
  }

  for (let b = 0; b < DM01_NR; b++) {
    out[b] = clamp(src[b], DEMON_U_LO[b], DEMON_U_HI[b]);
  }
  return out;
}

/**
 * Compile Japanese kana/text into a studio-grade `96 B / 10 ms` DM01 v3 binary.
 */
export function resolveDemonDm01(text, options = {}) {
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("demon_dm01_resolver: text must be a non-empty string");
  }
  const p = { ...DEMON_DM01_DEFAULTS, ...options };
  const trimmed = text.trim();
  const script = trimmed.startsWith("@") ? trimmed : `@demon: ${trimmed}`;
  const css = `@voice demon { pitch: ${p.pitch.toFixed(1)}Hz; mora: ${Math.round(p.mora)}ms; swing: 5.4st; tail: natural; }`;
  const { keyframes } = compileKoeScript(script, css, "demon");

  const clauseDelims = trimmed.match(/[、,。．.？?！!]/g) || [];
  const kfMoraIdx = new Int32Array(keyframes.length).fill(-1);
  const kfMoraTotal = new Int32Array(keyframes.length).fill(1);
  const kfClauseKind = new Uint8Array(keyframes.length);
  const kfPhraseIdx = new Int32Array(keyframes.length).fill(0);

  let phraseCounter = 0;
  for (let pa = 0, pb; pa < keyframes.length; pa = pb) {
    if (keyframes[pa].kind === "silence") { pb = pa + 1; continue; }
    pb = pa + 1;
    while (pb < keyframes.length && keyframes[pb].kind !== "silence") pb++;
    const delim = clauseDelims[phraseCounter] || "";
    const cKind = (delim === "？" || delim === "?") ? 3
      : (delim === "、" || delim === ",") ? 1
      : (delim === "。" || delim === "．" || delim === "." || delim === "！" || delim === "!") ? 2
      : 0;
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
  const VOICED_STOP_KANA = new Set(["が","ぎ","ぐ","げ","ご","だ","で","ど","ば","び","ぶ","べ","ぼ"]);
  const plan = [];
  let endMs = 0;

  for (let ki = 0; ki < keyframes.length; ki++) {
    const k = keyframes[ki];
    const prevK = ki > 0 ? keyframes[ki - 1] : null;
    const prev2K = ki > 1 ? keyframes[ki - 2] : null;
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

    const isIntervocalicVbar = vbar && prevK && prevK.kind === "vowel";
    // Intervocalic Japanese voiced stops (めが, etc.) lenite into continuous voiced glides (zero vertical knife cut!)
    const isIntervocalicVoicedBurst =
      k.kind === "burst" && VOICED_STOP_KANA.has(ch0) &&
      ((prevK && (prevK.kind === "vowel" || (prevK.sourceLabel || "").includes(":vbar"))) ||
       (prev2K && prev2K.kind === "vowel"));
    const isHighAfterVoiceless =
      k.kind === "vowel" && (k.vowelStart === "u" || k.vowelStart === "i") &&
      prevK && (prevK.kind === "burst" || prevK.kind === "fric") && (prevK.voicing ?? 0) < 0.25 && k.dtMs >= 50;
    const isAfterTap =
      k.kind === "vowel" && (k.vowelStart === "u" || k.vowelStart === "i") &&
      prevK && (prevK.kind === "tap" || (prevK.sourceLabel || "").includes(":tap")) && k.dtMs >= 50;

    // Authentic `demon` Japanese mora timing (crisp closures, light high vowels, lingering breathy final mora)
    let posRate = 1.0;
    if (k.kind === "vowel" && mTot >= 3 && mIdx >= 0) {
      const isFinal = mIdx === mTot - 1;
      if (mIdx === 0) posRate = 1.08;
      else if (isFinal && cKind === 2) posRate = 1.36;
      else if (isFinal && cKind === 3) posRate = 1.26;
      else if (isFinal && cKind === 1) posRate = 1.18;
      else if (isFinal) posRate = 1.22;
      else if (mIdx > 0 && mIdx < mTot - 1 && FAST_PARTICLES.has(ch0)) posRate = 0.85;
      else posRate = 0.94;
    }

    const baseDt =
      k.kind === "closure" ? Math.max(68, Math.round(k.dtMs * 1.95))
      : isIntervocalicVoicedBurst ? Math.min(12, k.dtMs)
      : k.kind === "burst" && (k.voicing ?? 0) < 0.25 ? Math.max(22, Math.round(k.dtMs * 1.5))
      : isIntervocalicVbar ? Math.min(14, k.dtMs)
      : isHighAfterVoiceless ? Math.max(36, Math.round(k.dtMs * 0.54))
      : isAfterTap ? Math.max(46, Math.round(k.dtMs * 0.72))
      : k.dtMs;
    const effDtMs = k.kind === "vowel" ? Math.max(36, Math.round(baseDt * posRate)) : baseDt;
    endMs += effDtMs;

    const fStart = getFormants(k.vowelStart);
    const fEnd = getFormants(k.vowelEnd);
    const atlasStart = getVowelAtlasVec(k.vowelStart);
    const atlasEnd = getVowelAtlasVec(k.vowelEnd);
    const locus = inferLocus(k.airKey, lbl);

    const makeFr = (u) => {
      const rawF0 = k.evalF0 ? k.evalF0(u) : mix(k.f0StartHz, k.f0EndHz, u);
      const tEase = nasal ? clamp((u - 0.72) * 3.5, 0, 1) : glide ? u : u * u * (3 - 2 * u);
      const shape = [
        mix(fStart[0], fEnd[0], tEase),
        mix(fStart[1], fEnd[1], tEase),
        mix(fStart[2], fEnd[2], tEase),
      ];
      if (nasal && locus) {
        shape[1] = mix(locus[1], fEnd[1], tEase);
        shape[2] = mix(locus[2], fEnd[2], tEase);
      }
      const forceVoiced = isIntervocalicVoicedBurst && rawF0 > 50;
      return {
        k, u, tEase, mIdx, mTot, cKind, pIdx,
        shape, atlasStart, atlasEnd, locus, nasal,
        vbar: vbar || isIntervocalicVoicedBurst,
        isTap, isHighAfterVoiceless,
        f0: (forceVoiced || k.voicing > 0.1) && rawF0 > 50 ? rawF0 : 0,
      };
    };

    const before = plan.length;
    while (plan.length * 10 + 5 < endMs) {
      const tMs = plan.length * 10 + 5;
      plan.push(makeFr(clamp((tMs - startMs) / Math.max(1e-3, effDtMs), 0, 1)));
    }
    if (plan.length === before && (k.kind === "burst" || isTap || vbar || k.kind === "fric" || k.kind === "aspir")) {
      plan.push(makeFr(0.5));
    }
  }

  // Normalize base pitch curve smoothly around `p.pitch` inside `demon`'s physiological range
  const voicedF0s = plan.filter((x) => x.f0 > 0).map((x) => x.f0).sort((a, b) => a - b);
  const medianF0 = voicedF0s.length ? voicedF0s[voicedF0s.length >> 1] : p.pitch;
  for (const fr of plan) {
    if (fr.f0 > 0) fr.f0 = clampDemonF0(p.pitch * Math.pow(fr.f0 / medianF0, 0.82 * p.contrast));
  }

  const n = plan.length;
  const rows = new Array(n);

  // Backward lookahead for anticipatory vowel F2 & lip-rounding coarticulation
  const nextF2 = new Float64Array(n).fill(2000);
  const nextLip = new Float64Array(n).fill(0);
  let lF2 = 2000, lLip = 0;
  for (let i = n - 1; i >= 0; i--) {
    nextF2[i] = lF2;
    nextLip[i] = lLip;
    if (plan[i].f0 > 0 && !plan[i].vbar && !plan[i].nasal) {
      lF2 = plan[i].shape[1];
      const jO = clamp((plan[i].shape[0] - 320) / 600, 0, 1);
      const tF = clamp((lF2 - 1080) / 1850, 0, 1);
      lLip = (1 - jO) * (1 - tF);
    }
  }

  // Lead-in studio silence (80 ms) for crisp playback & Air-Caress quiet floor
  const outRows = [];
  for (let s = 0; s < 8; s++) outRows.push({ f0: 0, harmRmsDb: -96, resRmsDb: -96, flags: 0 });

  for (let a = 0, b; a < n; a = b) {
    if (plan[a].k.kind === "silence") {
      outRows.push({ f0: 0, harmRmsDb: -96, resRmsDb: -96, flags: 0 });
      b = a + 1;
      continue;
    }
    b = a + 1;
    while (b < n && plan[b].k.kind !== "silence") b++;
    const lenF = b - a;
    const lenS = lenF / 100;
    const cKind = plan[a].cKind;
    const pIdx = plan[a].pIdx;
    const entryBoost = pIdx === 0 || (pIdx > 0 && a > 1 && plan[a - 1].cKind >= 2) ? 3.2 : 2.2;
    const tailDecay = cKind === 2 ? 6.2 : cKind === 1 ? 3.4 : 4.6;

    for (let j = a; j < b; j++) {
      const fr = plan[j];
      const tSec = (j - a) / 100;
      const remF = b - 1 - j;
      const pos = lenF > 1 ? (j - a) / (lenF - 1) : 0;

      if (fr.k.kind === "closure") {
        outRows.push({ f0: 0, harmRmsDb: -96, resRmsDb: -96, flags: 0 });
        continue;
      }

      // 1) Expressive Japanese high-teen prosody (`demon`'s bright opening, warm declination, cute breathy tail)
      let f0 = fr.f0;
      if (f0 > 0) {
        const declSt = -p.declination * clamp(tSec - 0.14 * lenS, -0.35, 1.25);
        const mPos = fr.mIdx >= 0 ? fr.mIdx + fr.u : 0;
        const prog = clamp(mPos / Math.max(1.5, fr.mTot - 0.5), 0, 1);
        const remM = Math.max(0, fr.mTot - mPos);
        let apSt = fr.mTot >= 3
          ? entryBoost * Math.exp(-mPos / 1.15) - 1.9 * prog
          : 1.8 * (1 - pos) - 0.5 * pos;
        if (remM < 1.15) {
          const uTail = Math.pow(1 - remM / 1.15, 1.35);
          if (cKind === 3) apSt += 4.5 * uTail;       // Question lift
          else if (cKind === 1) apSt += 2.1 * uTail;  // Comma continuation float
          else if (cKind === 2) apSt -= 1.0 * uTail;  // Gentle period settle
          else apSt += 1.9 * uTail;                   // Cute floating phrase-final curl (like `REAL demon`'s `こ`!)
        }
        // Subtle micro-pitch life so long vowels never sound static
        const microSt = 0.14 * Math.sin(2 * Math.PI * 2.4 * tSec + pIdx * 1.1);
        f0 = clampDemonF0(f0 * Math.pow(2, (declSt + 0.90 * apSt + microSt) / 12));
      }

      // 2) Coarticulated vocal-tract formants
      let [f1, f2, f3] = fr.shape;
      if (f0 > 0 && !fr.nasal && !fr.vbar && !fr.isTap) {
        const prevC = j > a && (plan[j - 1].f0 === 0 || plan[j - 1].nasal || plan[j - 1].isTap) ? plan[j - 1] : null;
        if (prevC && prevC.locus) {
          const w = 0.45 * Math.exp(-fr.u * 4.2);
          f1 = mix(f1, prevC.locus[0], w);
          f2 = mix(f2, prevC.locus[1], w);
          f3 = mix(f3, prevC.locus[2], w * 0.65);
        }
        if (fr.u > 0.62) {
          const wN = 0.26 * Math.pow((fr.u - 0.62) / 0.38, 1.4);
          f2 = mix(f2, nextF2[j], wN);
        }
      }

      const jawOpen = clamp((f1 - 320) / 600, 0, 1);
      const tongueFront = clamp((f2 - 1080) / 1850, 0, 1);
      const lipR = (1 - jawOpen) * (1 - tongueFront);

      // Phrase-final breath-dissolve factor (voice dissolves gracefully into warm studio air over last 130 ms!)
      const tailWin = cKind === 2 ? 15 : 13;
      const tailDissolve = remF < tailWin ? Math.pow(clamp(1 - remF / tailWin, 0, 1), 1.35) : 0;
      const breathBoost = clamp(tailDissolve * 1.1 + (fr.isHighAfterVoiceless ? 0.55 : 0), 0, 1.2);

      const isNoise = fr.k.kind === "fric" || fr.k.kind === "burst" || fr.k.kind === "aspir" || fr.k.kind === "breath_in";

      if (f0 > 0) {
        // Voiced studio HNM frame anchored to `DEMON_VOWEL_ATLAS`
        const { harmEnv40, resEnv28, baseHnrDiff } = buildVoicedHnm(
          fr.atlasStart, fr.atlasEnd, fr.tEase,
          f1, f2, f3, lipR, fr.nasal, fr.vbar, fr.isTap, breathBoost
        );

        const onsetDb = -2.8 * Math.exp(-(j - a) / 0.9);
        const tailHarmFade = -21.0 * Math.pow(tailDissolve, 1.45) - (remF < 3 ? 6.0 * (1 - remF / 3) : 0);
        const phraseArcDb = 2.6 * Math.exp(-pos / 0.38) - 3.6 * Math.pow(pos, 1.1);
        const highShortCut = fr.isHighAfterVoiceless ? -4.5 : 0;

        const harmRmsDb = clamp(
          -27.8 + clamp(fr.k.gainDb ?? 0, -14, 3) + onsetDb + phraseArcDb + tailHarmFade
          + highShortCut - (fr.isTap ? 4.5 : 0) - (fr.vbar ? 2.0 : 0) - (fr.nasal ? 2.8 : 0),
          -72, -21
        );

        // Authentic `demon` HNR dynamics (empirically calibrated from demon_ref_48k.wav):
        //   - Open vowels: crystal-clear studio voice (hnrDiff ~ -16.5..-18.5 dB)
        //   - High vowels after voiceless stops (`く/き/す`): airy & cute (hnrDiff ~ -6.5 dB)
        //   - Phrase-final dissolve (`こ`): `harmRmsDb` fades while `resRmsDb` blooms into warm studio breath!
        let hnrDiff = clamp(baseHnrDiff + 1.8 - 2.0 * lipR, -20.5, -14.0);
        if (fr.isHighAfterVoiceless) hnrDiff = mix(hnrDiff, -6.5, 0.80);
        if (fr.isTap) hnrDiff = mix(hnrDiff, -8.0, 0.72);
        if (fr.nasal) hnrDiff -= 4.5;
        if (isNoise) hnrDiff = Math.max(hnrDiff, -9.5);
        const tailResLift = 15.0 * tailDissolve;
        const tailResFade = remF < 4 ? -9.0 * Math.pow(1 - remF / 4, 1.4) : 0;
        const resRmsDb = clamp(harmRmsDb + hnrDiff + tailResLift + tailResFade, -78, -36);

        outRows.push({
          f0,
          harmRmsDb,
          resRmsDb,
          harmEnv40,
          resEnv28,
          relPhase12: DEMON_GLOTTAL_PHASE,
          hnr: clamp(0.97 - 0.35 * tailDissolve - (fr.isHighAfterVoiceless ? 0.14 : 0), 0.35, 0.99),
          flags: 1 | 4 | 8,
        });
      } else if (isNoise) {
        // Unvoiced studio consonant levels empirically measured from `demon_ref_48k.wav`:
        //   s=-50.5, sh=-52.0, t=-49.5, k=-41.0, h=-52.5 dB (soft sibilants, crisp /k/ bursts!)
        const ak = (fr.k.airKey || "").toLowerCase();
        const shapeEnv = 20 * Math.log10(0.36 + 0.64 * Math.sin(Math.PI * clamp(fr.u, 0.10, 0.90)));
        let baseDb = -52.5;
        if (ak === "s" || ak === "ts") baseDb = -50.5;
        else if (ak === "sh" || ak === "ch") baseDb = -52.0;
        else if (ak === "t") baseDb = -49.5;
        else if (ak.startsWith("k")) baseDb = -41.0;
        else baseDb = -52.5;

        const resRmsDb = clamp(baseDb + shapeEnv - 1.5 * pos, -76, -39);
        const resEnv28 = buildConsonantRes28(ak, nextF2[j], nextLip[j]);
        outRows.push({
          f0: 0,
          harmRmsDb: -96,
          resRmsDb,
          resEnv28,
          hnr: 0,
          flags: 2 | 8,
        });
      } else {
        outRows.push({ f0: 0, harmRmsDb: -96, resRmsDb: -96, flags: 0 });
      }
    }
  }

  // Clean trailing silence (100 ms)
  for (let t = 0; t < 10; t++) outRows.push({ f0: 0, harmRmsDb: -96, resRmsDb: -96, flags: 0 });

  const dm01 = buildDm01Bytes(outRows, DM01_SR, DM01_HOP);
  return {
    dm01,
    rows: outRows.length,
    durationSec: (outRows.length * DM01_HOP) / DM01_SR,
    sampleRate: DM01_SR,
    params: p,
  };
}

export function encodeWav16(pcm, sr = DM01_SR) {
  const n = pcm.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0, 4, "ascii");
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVEfmt ", 8, 8, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, 4, "ascii");
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    buf.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  return buf;
}

export function synthesizeDemonDm01(text, options = {}) {
  const res = resolveDemonDm01(text, options);
  const pcm = decodeDm01(res.dm01, { seed: res.params.seed });
  return {
    ...res,
    pcm,
    sr: DM01_SR,
    wav: encodeWav16(pcm, DM01_SR),
  };
}
