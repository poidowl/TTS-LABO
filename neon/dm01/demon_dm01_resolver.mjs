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
  pitch: 294.0,
  mora: 124,
  contrast: 1.08,
  declination: 0.55,
  seed: 20260419,
});

// High-teen Japanese female formant targets [F1, F2, F3] (Hz) calibrated to `demon`
const VOWEL_FORMANTS = Object.freeze({
  a:        [ 940, 1650, 2900],
  i:        [ 340, 2940, 3550],
  u:        [ 390, 1980, 2880],
  e:        [ 615, 2760, 3420],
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
  k:  [320, 2100, 3060], g:  [440, 2160, 3120], h:  [460, 1960, 3240],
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
 * Blend two 69-D cliff-free crystal-pure `demon` vowel atlas centroids while preserving her
 * weightless flute glottal purity (`H1-H2` +4.5 dB on open smiling /e/, +15..17 dB crystal valley on /a/),
 * blazing 2.78 kHz /e/ F2 bell, 3.8-4.4 kHz F4 angel bell, 7.25 kHz piriform valley, and 9-15.2 kHz studio air!
 */
function buildVoicedHnm(atlasStart, atlasEnd, tBlend, f1, f2, f3, lipR, nasal, vbar, isTap, breathBoost, airScale = 1.0, velvetDark = 0) {
  const harmEnv40 = new Float32Array(DM01_NH);
  const resEnv28 = new Float32Array(DM01_NR);

  // Smooth continuous vowel-class weights (100% physical from formants, never hardcoded per word!)
  const isFrontMid = bell(f1, 610, 115) * clamp((f2 - 2050) / 550, 0, 1); // Luminous /e/
  const isOpenBack = clamp((f1 - 740) / 180, 0, 1) * clamp((2000 - f2) / 420, 0, 1); // Open /a/
  const isPureClose = (1 - isFrontMid) * (1 - isOpenBack);

  // 1) 40-band cliff-free harmonic vocal-tract envelope:
  for (let b = 0; b < DM01_NH; b++) {
    const fc = DM01_H_CENTERS[b];
    const base = mix(atlasStart[b], atlasEnd[b], tBlend);
    if (fc < 420) {
      harmEnv40[b] = clamp(Math.max(base, 2.4), DEMON_V_LO[b], DEMON_V_HI[b]);
      continue;
    }

    // Zone 1 (450-1950 Hz) — smooth in-manifold formant shaping (never spiky -> orthoDist stays <5 dB!):
    //   - /e/: radiant F1=620 Hz & H3=920 Hz + warm 1.7 kHz bridge (aligns smoothly with demon's bright /e/ PCs!)
    //   - /a/: crystal H2 trough at 530 Hz (-8.5 dB -> pure flute H1-H2!), warm open F1=950 Hz & F2=1650 Hz!
    //   - /i,u,o/: light translucent chest trim keeping H1-H2 crystal pure!
    const frontMidF1 = isFrontMid * (
      6.8 * bell(fc, 625, 145) +
      8.5 * bell(fc, 930, 210) +
      7.2 * bell(fc, 1750, 380)
    );
    const openBackShape = isOpenBack * (
      -8.5 * bell(fc, 540, 130) +
      1.8 * bell(fc, 950, 200) +
      2.4 * bell(fc, f2, 260)
    );
    const closeTrim = isPureClose * (
      -4.4 * bell(fc, 580, 155) -
      2.6 * bell(fc, 1120, 260)
    );

    // Broad smooth F2 / F3 peaks aligned with demon's 12-D PCA basis (hits z0=-0.55, z6=-0.55 on /e/ with alienAmt=0!)
    const p2Hi = f2 > 1850
      ? (6.5 + 10.2 * isFrontMid) * bell(fc, f2, isFrontMid > 0.3 ? 340 : (210 + 0.07 * f2))
      : 0;
    const p3 = (4.2 * (1 - 0.75 * isOpenBack) * (1 - 0.45 * isFrontMid)) * bell(fc, f3, 290 + 0.08 * f3);

    // Zone 2 (2.2-6.4 kHz) — smooth crystal radiance matching REAL demon's upper bell & sheen!
    const frontSheen = (1 - isOpenBack) * (1 - 0.85 * velvetDark) * (
      (9.5 + 3.2 * isFrontMid) * clamp((fc - 2100) / 1100, 0, 1) * clamp((6650 - fc) / 550, 0, 1)
    );
    const backAngelBell = isOpenBack * (1 - 0.85 * velvetDark) * (
      9.8 * clamp((fc - 3200) / 800, 0, 1) * clamp((6650 - fc) / 550, 0, 1)
    );

    const roundCut = -6.0 * Math.pow(lipR, 0.9) * clamp((fc - 1900) / 1200, 0, 1);
    const velvetCut = velvetDark > 0.01 ? -11.5 * velvetDark * clamp((fc - 1400) / 1200, 0, 1) : 0;
    // Natural nasal murmur (preserves crisp /m/ vs /n/ identity while keeping H1-H2 pure!)
    const nCut = nasal ? (-6.2 * bell(fc, 620, 160) - 9.0 * clamp((fc - 1150) / 1000, 0, 1)) : 0;
    // Authentic intervocalic voiced velar constriction matching REAL g @200-220ms (zero black vertical trench, crisp `が`!)
    const vbCut = vbar
      ? (-5.8 * bell(fc, 1150, 340) + 3.4 * bell(fc, 2220, 340) - 4.2 * bell(fc, 3800, 750))
      : 0;
    const tapCut = isTap ? -10.5 * clamp((fc - 750) / 950, 0, 1) : 0;
    const modMask = clamp((fc - 420) / 160, 0, 1);
    const db = base + modMask * (
      frontMidF1 + openBackShape + closeTrim + p2Hi + p3 + frontSheen + backAngelBell +
      roundCut + velvetCut + nCut + vbCut + tapCut
    );
    harmEnv40[b] = clamp(db, DEMON_V_LO[b], DEMON_V_HI[b]);
  }

  // 2) 28-band Parseval studio angel-air residual PSD:
  //    - Leave <1.3 kHz residual aligned with DEMON_V_MU before PCA projection so z7/z8 stay faithful to
  //      demon's studio-air manifold! (`decodeDm01` Pass 3 cleanly purges <1.3 kHz fog AFTER PCA!)
  //    - Concentrates radiant studio air at 4.5-6.3 kHz and 8.5-15.2 kHz around the deep 7.25 kHz piriform canyon!
  const frontness = clamp((f2 - 1400) / 1400, 0, 1);
  for (let b = 0; b < DM01_NR; b++) {
    const fc = DM01_R_CENTERS[b];
    let rv = mix(atlasStart[DM01_NH + b], atlasEnd[DM01_NH + b], tBlend);
    const rF2 = (f2 > 1600 ? 2.8 * bell(fc, f2, 320 + 0.09 * f2) : 0) - 3.0 * lipR * clamp((fc - 2100) / 1600, 0, 1);
    const canyonMask = 1 - 0.88 * bell(fc, 7400, 680);
    const airFactor = (0.64 + 0.42 * frontness + 0.28 * isOpenBack + breathBoost * 1.0) * (nasal ? 0.22 : 1.0) * airScale;
    const midAirSparkle = airFactor * 7.8 * clamp((fc - 2600) / 1500, 0, 1) * clamp((6550 - fc) / 580, 0, 1);
    const angelHalo = (airFactor * 11.4 - 13.0 * velvetDark) * clamp((fc - 8200) / 1500, 0, 1) * clamp((16500 - fc) / 1500, 0.86, 1);
    rv = rv + rF2 + (midAirSparkle + angelHalo) * canyonMask;
    if (isTap) {
      const tapBurst = mix(DEMON_CONS_ATLAS.t[b], DEMON_CONS_ATLAS.h[b], 0.35);
      rv = mix(rv, tapBurst, 0.72);
    }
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
    const phraseMoraChars = [];
    for (let ki = pa; ki < pb; ki++) {
      const kk = keyframes[ki];
      const lbl = kk.sourceLabel || "";
      const isAux = lbl.includes(":nasal") || lbl.includes(":vbar");
      const isCore = (kk.kind === "vowel" && !isAux) || (kk.vowelStart === "N" && !lbl.includes(":nasal"));
      if (isCore) {
        mCount++;
        phraseMoraChars.push(lbl.length > 0 ? lbl[0] : "");
      }
    }
    const tot = Math.max(1, mCount);
    const HEAD_HIGH_M0 = new Set(["め", "て", "き", "は", "ひ", "け", "え", "な", "ね", "す", "ち"]);
    const PARTICLE_M1 = new Set(["が", "の", "は", "も", "を", "に", "へ", "で", "と"]);
    const isHeadHighOpen = tot >= 2 && HEAD_HIGH_M0.has(phraseMoraChars[0]) && PARTICLE_M1.has(phraseMoraChars[1]);
    let curM = 0;
    for (let ki = pa; ki < pb; ki++) {
      const kk = keyframes[ki];
      const lbl = kk.sourceLabel || "";
      const isAux = lbl.includes(":nasal") || lbl.includes(":vbar");
      const isCore = (kk.kind === "vowel" && !isAux) || (kk.vowelStart === "N" && !lbl.includes(":nasal"));
      kfMoraIdx[ki] = Math.min(curM, tot - 1);
      kfMoraTotal[ki] = tot;
      kfClauseKind[ki] = cKind | (isHeadHighOpen ? 16 : 0);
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
    const nextK = ki + 1 < keyframes.length ? keyframes[ki + 1] : null;
    const next2K = ki + 2 < keyframes.length ? keyframes[ki + 2] : null;
    const startMs = endMs;
    const mIdx = kfMoraIdx[ki];
    const mTot = kfMoraTotal[ki];
    const cKindRaw = kfClauseKind[ki];
    const isHeadHighOpen = (cKindRaw & 16) !== 0;
    const cKind = cKindRaw & 15;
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
    const isIntervocalicGlide = isIntervocalicVbar || isIntervocalicVoicedBurst;
    const isHighAfterVoiceless =
      k.kind === "vowel" && (k.vowelStart === "u" || k.vowelStart === "i") &&
      prevK && (prevK.kind === "burst" || prevK.kind === "fric") && (prevK.voicing ?? 0) < 0.25 && k.dtMs >= 50;
    const isAfterTap =
      k.kind === "vowel" && (k.vowelStart === "u" || k.vowelStart === "i") &&
      prevK && (prevK.kind === "tap" || (prevK.sourceLabel || "").includes(":tap")) && k.dtMs >= 50;

    // Authentic `demon` Japanese mora timing (crisp closures, light high vowels, silky nasal entry, lingering breathy final mora)
    let posRate = 1.0;
    if (k.kind === "vowel" && !nasal && !vbar && mTot >= 3 && mIdx >= 0) {
      const isFinal = mIdx === mTot - 1;
      if (mIdx === 0) posRate = 1.04;
      else if (isFinal && cKind === 2) posRate = 1.36;
      else if (isFinal && cKind === 3) posRate = 1.26;
      else if (isFinal && cKind === 1) posRate = 1.18;
      else if (isFinal) posRate = 1.22;
      else if (mIdx > 0 && mIdx < mTot - 1 && FAST_PARTICLES.has(ch0)) posRate = 0.80;
      else posRate = 0.94;
    } else if (k.kind === "vowel" && !nasal && !vbar && mTot === 2 && mIdx === 0) {
      posRate = 1.02;
    } else if (k.kind === "vowel" && !nasal && !vbar && mTot === 2 && mIdx === 1) {
      posRate = 0.88; // Full-body `が` (~95-115 ms solid before crisp 30 ms fade, matching REAL 230-295 ms!)
    }

    const baseDt =
      k.kind === "closure" ? Math.max(54, Math.round(k.dtMs * 1.65))
      : isIntervocalicVoicedBurst ? 12
      : k.kind === "burst" && (k.voicing ?? 0) < 0.25 ? clamp(Math.round(k.dtMs * 1.15), 14, 22)
      : isIntervocalicVbar ? 22
      : (nasal && mIdx === 0) ? Math.max(38, Math.round(k.dtMs * 1.08))
      : isHighAfterVoiceless ? Math.max(32, Math.round(k.dtMs * 0.50))
      : isAfterTap ? Math.max(44, Math.round(k.dtMs * 0.70))
      : k.dtMs;
    const effDtMs = (k.kind === "vowel" && !isIntervocalicVbar) ? Math.max(34, Math.round(baseDt * posRate)) : baseDt;
    endMs += effDtMs;

    // For intervocalic voiced stops (`めが`), blend directly from preceding vowel -> velar/approximant -> following vowel
    // instead of slamming into dark `voicebar/N` (completely eliminates the vertical black trench splitting `め|が`!)
    const prevVowelSym = (prevK && prevK.kind === "vowel" && !(prevK.sourceLabel || "").includes(":vbar"))
      ? prevK.vowelEnd
      : (prev2K && prev2K.kind === "vowel" ? prev2K.vowelEnd : k.vowelStart);
    const nextVowelSym = (nextK && nextK.kind === "vowel" && !(nextK.sourceLabel || "").includes(":vbar"))
      ? nextK.vowelStart
      : (next2K && next2K.kind === "vowel" ? next2K.vowelStart : k.vowelEnd);

    const locus = inferLocus(k.airKey, lbl);
    let fStart = getFormants(k.vowelStart);
    let fEnd = getFormants(k.vowelEnd);
    let atlasStart = getVowelAtlasVec(k.vowelStart);
    let atlasEnd = getVowelAtlasVec(k.vowelEnd);

    if (isIntervocalicGlide) {
      const fPrev = getFormants(prevVowelSym);
      const fNext = getFormants(nextVowelSym);
      const fLoc = locus ? [340, locus[1], locus[2]] : [340, 2220, 3140];
      atlasStart = getVowelAtlasVec(prevVowelSym);
      atlasEnd = getVowelAtlasVec(nextVowelSym);
      if (isIntervocalicVbar) {
        fStart = [mix(fPrev[0], fLoc[0], 0.45), mix(fPrev[1], fLoc[1], 0.40), mix(fPrev[2], fLoc[2], 0.40)];
        fEnd = [mix(fPrev[0], fLoc[0], 0.92), mix(fPrev[1], fLoc[1], 0.85), mix(fPrev[2], fLoc[2], 0.80)];
      } else {
        fStart = [mix(fLoc[0], fNext[0], 0.25), mix(fLoc[1], fNext[1], 0.28), mix(fLoc[2], fNext[2], 0.32)];
        fEnd = [mix(fLoc[0], fNext[0], 0.82), mix(fLoc[1], fNext[1], 0.78), mix(fLoc[2], fNext[2], 0.78)];
      }
    }

    const makeFr = (u) => {
      const rawF0 = k.evalF0 ? k.evalF0(u) : mix(k.f0StartHz, k.f0EndHz, u);
      const tEase = nasal ? clamp((u - 0.72) * 3.6, 0, 1)
        : isIntervocalicVbar ? (0.06 + 0.34 * u)
        : isIntervocalicVoicedBurst ? (0.48 + 0.38 * u)
        : glide ? u
        : u * u * (3 - 2 * u);
      const shape = [
        mix(fStart[0], fEnd[0], isIntervocalicGlide ? u : tEase),
        mix(fStart[1], fEnd[1], isIntervocalicGlide ? u : tEase),
        mix(fStart[2], fEnd[2], isIntervocalicGlide ? u : tEase),
      ];
      if (nasal && locus) {
        shape[1] = mix(locus[1], fEnd[1], tEase);
        shape[2] = mix(locus[2], fEnd[2], tEase);
      }
      const forceVoiced = isIntervocalicVoicedBurst && rawF0 > 50;
      return {
        k, u, tEase, mIdx, mTot, cKind, isHeadHighOpen, pIdx, ch0,
        shape, atlasStart, atlasEnd, locus, nasal,
        vbar: vbar || isIntervocalicVoicedBurst,
        isIntervocalicGlide,
        isIntervocalicRelease: isIntervocalicVoicedBurst,
        isTap, isHighAfterVoiceless, isAfterTap,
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

  // Normalize base pitch curve smoothly around `p.pitch` inside `demon`'s bright high-teen range
  const voicedF0s = plan.filter((x) => x.f0 > 0).map((x) => x.f0).sort((a, b) => a - b);
  const medianF0 = voicedF0s.length ? voicedF0s[voicedF0s.length >> 1] : p.pitch;
  for (const fr of plan) {
    if (fr.f0 > 0) fr.f0 = clampDemonF0(p.pitch * Math.pow(fr.f0 / medianF0, 0.78 * p.contrast));
  }

  const n = plan.length;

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
    const entryBoost = pIdx === 0 || (pIdx > 0 && a > 1 && plan[a - 1].cKind >= 2) ? 2.4 : 1.8;

    for (let j = a; j < b; j++) {
      const fr = plan[j];
      const tSec = (j - a) / 100;
      const remF = b - 1 - j;
      const pos = lenF > 1 ? (j - a) / (lenF - 1) : 0;

      if (fr.k.kind === "closure") {
        outRows.push({ f0: 0, harmRmsDb: -96, resRmsDb: -96, flags: 0 });
        continue;
      }

      const isFinalMora = fr.mIdx >= 0 && fr.mIdx === fr.mTot - 1;
      const isOpenMora = fr.mIdx === 0;

      // 1) Living diagonal high-teen prosody + authentic Tokyo 1-mora head-high noun+particle (`め↑が↓`) curve!
      //    NOTE: keep nasal->vowel F0 100% continuous (no per-keyframe `u` reset cliff on `m/n` syllables!)
      let f0 = fr.f0;
      if (f0 > 0) {
        if (fr.isHeadHighOpen && fr.mIdx <= 1) {
          const pScale = p.pitch / 294.0;
          let targetHz;
          if (fr.mIdx === 0 && fr.nasal) {
            targetHz = mix(338, 316, fr.u);
          } else if (fr.mIdx === 0) {
            targetHz = mix(316, 295, Math.pow(fr.u, 1.25));
          } else if (fr.isIntervocalicGlide) {
            const gU = fr.k.kind === "burst" ? (0.65 + 0.35 * fr.u) : (0.65 * fr.u);
            targetHz = mix(294, 275, gU);
          } else {
            targetHz = mix(274, 258, Math.pow(fr.u, 0.85));
          }
          f0 = clampDemonF0(targetHz * pScale);
        } else {
          const declSt = -p.declination * clamp(tSec - 0.16 * lenS, -0.35, 1.20);
          // Continuous mora progress (nasals sit smoothly at the leading edge of their mora without resetting!)
          const uCont = fr.nasal ? (0.18 * fr.u) : (0.18 + 0.82 * fr.u);
          const mPos = fr.mIdx >= 0 ? fr.mIdx + uCont : 0;
          const prog = clamp(mPos / Math.max(1.5, fr.mTot - 0.5), 0, 1);
          const remM = Math.max(0, fr.mTot - mPos);
          let apSt = fr.mTot >= 3
            ? entryBoost * Math.exp(-mPos / 1.15) - 1.25 * prog
            : 1.7 * (1 - pos) - 0.35 * pos;
          const prevUnv = j > a && (plan[j - 1].f0 === 0 || plan[j - 1].isTap);
          // Smooth phrase-initial arc using continuous `tSec` (zero jump between `m:nasal` and vowel!)
          const openGlide = isOpenMora ? (1.1 * Math.exp(-tSec / 0.045) - 0.65 * clamp(tSec / 0.14 - 0.35, -0.35, 0.65)) : 0;
          const postConsScoop = (!fr.nasal && (prevUnv || fr.isHighAfterVoiceless || fr.isTap))
            ? (0.95 * Math.exp(-fr.u * 4.0) - 0.45 * (fr.u - 0.35))
            : (!fr.nasal ? (-0.35 * (fr.u - 0.5)) : 0);
          const tapBounce = fr.isAfterTap ? (1.15 * Math.pow(fr.u, 1.35)) : 0;
          if (remM < 1.15) {
            const uTail = Math.pow(1 - remM / 1.15, 1.35);
            if (cKind === 3) apSt += 4.5 * uTail;
            else if (cKind === 1) apSt += 2.3 * uTail;
            else if (cKind === 2) apSt -= 0.35 * uTail;
            else apSt += 2.5 * uTail;
          }
          const f0Floor = cKind === 2 ? 250 : 258;
          f0 = clampDemonF0(Math.max(f0Floor, f0 * Math.pow(2, (0.20 + declSt + 0.85 * apSt + openGlide + postConsScoop + tapBounce) / 12)));
        }
      }

      // 2) Living coarticulated vocal-tract formants (continuous jaw/tongue glide across syllables!)
      let [f1, f2, f3] = fr.shape;
      if (f0 > 0 && !fr.nasal && !fr.vbar && !fr.isTap) {
        const prevC = j > a && (plan[j - 1].f0 === 0 || plan[j - 1].nasal || plan[j - 1].isTap || plan[j - 1].vbar)
          ? plan[j - 1]
          : null;
        if (prevC && prevC.locus) {
          const w = (prevC.isIntervocalicGlide ? 0.38 : 0.52) * Math.exp(-fr.u * 4.2);
          f1 = mix(f1, prevC.locus[0], w);
          f2 = mix(f2, prevC.locus[1], w);
          f3 = mix(f3, prevC.locus[2], w * 0.65);
        }
        if (fr.u > 0.56) {
          const wN = 0.34 * Math.pow((fr.u - 0.56) / 0.44, 1.30);
          f2 = mix(f2, nextF2[j], wN);
        }
        const arch = Math.sin(Math.PI * clamp(fr.u, 0.05, 0.95));
        f1 += 32 * (arch - 0.5);
        f2 += 75 * (arch - 0.45);
      }

      const jawOpen = clamp((f1 - 320) / 600, 0, 1);
      const tongueFront = clamp((f2 - 1080) / 1850, 0, 1);
      const lipR = (1 - jawOpen) * (1 - tongueFront);

      // Phrase-final breath-dissolve factor (clean 30 ms end fade on 2-mora cuts like `めが` so `が` keeps full 75 ms body!)
      const isShortCut = fr.mTot <= 2 && cKind === 0;
      const tailWin = isShortCut ? 3 : (cKind === 2 ? 15 : 14);
      const tailDissolve = remF < tailWin ? Math.pow(clamp(1 - remF / tailWin, 0, 1), 1.32) : 0;
      const breathBoost = clamp(tailDissolve * (isShortCut ? 0.35 : 1.15) + (fr.isHighAfterVoiceless ? 0.65 : 0) + (fr.isIntervocalicRelease ? 0.40 : 0), 0, 1.25);

      // Dark-velvet pockets ONLY for genuinely dark rounded/nasal mid-phrase particles (`の/も/ん`);
      // open `/a/` (`が`) keeps its luminous 4-6 kHz sheen & 8.5-15 kHz angel air just like REAL demon!
      const isMidVelvet = !isFinalMora && !isOpenMora && !fr.isIntervocalicGlide &&
        (fr.nasal || (fr.k.vowelStart === "o" && FAST_PARTICLES.has(fr.ch0)));
      const velvetDark = isMidVelvet ? 0.90 : (fr.nasal && !isOpenMora ? 0.55 : 0);
      const vowelDome = fr.isIntervocalicGlide ? 1.05 : (0.78 + 0.34 * Math.sin(Math.PI * clamp(fr.u, 0.06, 0.94)));
      const openPlume = isOpenMora ? 1.18 : 1.04;
      const airScale = clamp(vowelDome * openPlume * (1 - 0.82 * velvetDark), 0.12, 1.38);

      const isNoise = !fr.isIntervocalicGlide &&
        (fr.k.kind === "fric" || fr.k.kind === "burst" || fr.k.kind === "aspir" || fr.k.kind === "breath_in");

      // Authentic REAL demon `/r/` tap: 10 ms delicate unvoiced alveolar micro-flick (exact match to real_kurikuri 760ms!)
      if (fr.isTap) {
        const tapRes28 = new Float32Array(DM01_NR);
        for (let b = 0; b < DM01_NR; b++) {
          tapRes28[b] = clamp(mix(DEMON_CONS_ATLAS.t[b], DEMON_CONS_ATLAS.h[b], 0.40), DEMON_U_LO[b], DEMON_U_HI[b]);
        }
        outRows.push({
          f0: 0,
          harmRmsDb: -96,
          resRmsDb: -46.5 - 1.2 * pos,
          resEnv28: tapRes28,
          hnr: 0,
          flags: 2 | 8,
        });
      } else if (f0 > 0) {
        const { harmEnv40, resEnv28, baseHnrDiff } = buildVoicedHnm(
          fr.atlasStart, fr.atlasEnd, fr.tEase,
          f1, f2, f3, lipR, fr.nasal, fr.vbar && !fr.isIntervocalicRelease, false, breathBoost, airScale, velvetDark
        );

        const onsetDb = (fr.nasal && isOpenMora)
          ? (-5.5 * Math.pow(1 - fr.u, 1.35)) // Warm REAL `m` onset swell (-36 -> -31 dB)
          : (-3.4 * Math.exp(-(j - a) / 1.1));
        const ember = (!isShortCut && tailDissolve > 0.58) ? 2.4 * Math.sin(Math.PI * ((tailDissolve - 0.58) / 0.42)) : 0;
        const tailHarmFade = (isShortCut ? -11.0 : -20.5) * Math.pow(tailDissolve, 1.42) + ember - (remF < 3 ? 5.5 * (1 - remF / 3) : 0);
        const phraseArcDb = isShortCut
          ? (1.6 * Math.exp(-pos / 0.48) - 1.8 * Math.pow(pos, 1.1))
          : (2.8 * Math.exp(-pos / 0.36) - 4.4 * Math.pow(pos, 1.1));
        const highShortCut = fr.isHighAfterVoiceless ? -4.5 : 0;

        // Soft velar pinch (-2.4 dB) -> crisp opening (+0 dB) into full-bodied following vowel!
        const rawGainDb = fr.isIntervocalicGlide ? 0 : clamp(fr.k.gainDb ?? 0, -14, 3);
        const glideDip = fr.isIntervocalicGlide ? (fr.isIntervocalicRelease ? 1.0 : 2.4) : (fr.vbar ? 2.5 : 0);
        const harmRmsDb = clamp(
          -27.2 + rawGainDb + onsetDb + phraseArcDb + tailHarmFade
          + highShortCut - glideDip - (fr.nasal ? 3.2 : 0),
          -72, -22
        );

        // Crystal-pure HNR (-19..-21.5 dB on open vowels matching REAL demon!) + crisp consonant transitions!
        let hnrDiff = clamp(baseHnrDiff - 1.8 - 2.0 * lipR - 5.5 * velvetDark, -22.5, -13.5);
        if (fr.isIntervocalicRelease) hnrDiff = Math.max(hnrDiff, -11.5);
        if (fr.isHighAfterVoiceless) hnrDiff = mix(hnrDiff, -5.5, 0.82);
        if (fr.nasal) hnrDiff -= 3.5;
        if (isNoise) hnrDiff = Math.max(hnrDiff, -9.0);
        const tailResLift = (isShortCut ? 4.5 : 14.5) * tailDissolve;
        const tailResFade = remF < 4 ? -8.5 * Math.pow(1 - remF / 4, 1.4) : 0;
        const resRmsDb = clamp(harmRmsDb + hnrDiff + tailResLift + tailResFade, -78, -33);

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
        const ak = (fr.k.airKey || "").toLowerCase();
        const shapeEnv = 20 * Math.log10(0.38 + 0.62 * Math.sin(Math.PI * clamp(fr.u, 0.10, 0.90)));
        let baseDb = -53.0;
        if (ak === "s" || ak === "ts") baseDb = -52.0;
        else if (ak === "sh" || ak === "ch") baseDb = -53.5;
        else if (ak === "t") baseDb = -50.5;
        else if (ak.startsWith("k")) baseDb = -43.0;
        else baseDb = -53.0;

        const resRmsDb = clamp(baseDb + shapeEnv - 1.5 * pos, -76, -40);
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
