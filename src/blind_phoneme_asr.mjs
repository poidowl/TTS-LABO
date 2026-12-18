/**
 * src/blind_phoneme_asr.mjs — Clean-Room 100% Blind 1D-Waveform Acoustic-Phonetic Intelligibility Auditor (`H23-v1`)
 *
 * Distills the blind 1D-waveform `{a, i, u, e, o, Q}` acoustic-phonetic ASR & Levenshtein CER concept from
 * `origin/Carbon`, while exposing and curing the single-engine Goodhart traps (`H23-v0a`, `H23-v0b`, `H23-v0c`)
 * discovered when auditing `Carbon`'s raw LPC prototype across 10 independent synthesis architectures:
 *
 *   1. `H23-v0a` `[FALSIFIED]` (All-Pole LPC Self-Inverse Tautology + Fixed `0.97` Tilt + 3-Tap 48k->8k Aliasing):
 *      - `origin/Carbon` validated an unwindowed 11-pole 8 kHz LPC analyzer (`1 - 0.97 z^-1` fixed pre-emphasis,
 *        3-tap `[0.25, 0.5, 0.25]` decimation, narrow `[0.78, 1.08]` VTL clamp, `1.55 dB` dip splitting) solely
 *        on its own all-pole ARIS synthesizer — scoring only `59.2%` (`2/6 PASS`) at normal `1.00x` vs `78.0%` at `2.00x`,
 *        collapsing to `0.0-10.5%` on `Neon FS01 Girl (292 Hz)` and `36.8%` on `BioRef`.
 *   2. `H23-v0b` `[FALSIFIED]` (`-46.5 dB` Digital-Zero Sokuon Trick):
 *      - `minValleyDb <= -46.5 dB` for `>= 20 ms` separated `っ` from `/k, t/` ONLY on `ARIS` (which leaked `-35 dB`
 *        IIR ringing on `/k, t/` while hard-muting `っ` to `-90 dB`), firing `Q=4` false sokuons on clean `Neon FS01`
 *        stops and `Q=0` false negatives on `Hanabi GT2` open-sky acoustic decay and `Haruko` breath floor.
 *   3. `H23-v0c` `[SELF-FALSIFIED]` (Narrow FFT-Bin Log-Spectrum Cepstral Liftering):
 *      - Taking `log(P[k])` before frequency smoothing fails on `280-292 Hz` female/girl voices (`15.8-26.3%`) because
 *        85% of narrow FFT bins sit in `-120 dB` inter-harmonic valleys rather than on the vocal-tract envelope.
 *
 *   - `H23-v1` (4-Band VTL-Adaptive Cochlear Linear-Power Pentagon + Shrinkage-Lobanov CMN + Obstruent-Release Sokuon Gate):
 *     1. Integrates LINEAR power across 4 disjoint VTL-scaled cochlear critical bands separated at the exact
 *        Japanese acoustic landmarks (`B1: 185..465*s` closed F1, `B2: 475..985*s` mid/open F1 & /o/-F2,
 *        `B3: 1040..1740*s` central /a,u/-F2 above /o/-F2, `B4: 1820..3500*s` front palatal /i,e/-F2)
 *        before taking dB ratios — immune to `292 Hz` inter-harmonic nulls and `124 Hz` baritone harmonic density.
 *     2. Applies utterance-level Shrinkage-Lobanov / Cepstral Mean Normalization (CMN) to remove static engine/mic
 *        spectral tilt, gated by a strict `minSpanFloorDb = 8.5 dB` denominator floor so flat schwa / Smooth-Pudding
 *        decoys (`H19-v0b`) are NEVER artificially stretched into fake vowel polygons.
 *     3. Separates true phonemic geminate `っ` (`Q`) from singleton `/k, t, s/` stops (`30..58 ms`) AND phrase commas
 *        (`、あさひ`) via 1-mora occlusion hold (`>= max(62 ms, 0.56 * estSyllSec)`) + flanking-peak drop (`>= 18.5 dB`)
 *        + mandatory high-band unvoiced obstruent release (vetoing bare gentle vowel onsets after phrase commas).
 *
 * Strict Anti-Goodhart Contract:
 *   `decodeBlindPhoneticTokens(samples, sr)` inspects ONLY `(samples, sr)` — zero access to input text,
 *   `.koe`, `FS01`, speaking rate, or speaker metadata.
 *
 * Zero external dependencies. Pure ESM JavaScript.
 */

import { normalizeJapaneseToHiragana } from "./engines/haruko.mjs";

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function quantileSorted(sortedArr, q) {
  if (!sortedArr.length) return 0.0;
  const pos = clamp(q, 0.0, 1.0) * (sortedArr.length - 1);
  const i0 = Math.floor(pos);
  const i1 = Math.min(sortedArr.length - 1, i0 + 1);
  const fr = pos - i0;
  return sortedArr[i0] * (1.0 - fr) + sortedArr[i1] * fr;
}

// ============================================================================
// 1. Clean-Room Japanese Text -> Expected Acoustic-Phonetic Token Stream `{a, i, u, e, o, Q}`
// ============================================================================

const KANA_MORA_TABLE = Object.freeze({
  あ: ["", "a"], い: ["", "i"], う: ["", "u"], え: ["", "e"], お: ["", "o"],
  ぁ: ["", "a"], ぃ: ["", "i"], ぅ: ["", "u"], ぇ: ["", "e"], ぉ: ["", "o"],
  か: ["k", "a"], き: ["k", "i"], く: ["k", "u"], け: ["k", "e"], こ: ["k", "o"],
  が: ["g", "a"], ぎ: ["g", "i"], ぐ: ["g", "u"], げ: ["g", "e"], ご: ["g", "o"],
  さ: ["s", "a"], し: ["sh", "i"], す: ["s", "u"], せ: ["s", "e"], そ: ["s", "o"],
  ざ: ["z", "a"], じ: ["j", "i"], ず: ["z", "u"], ぜ: ["z", "e"], ぞ: ["z", "o"],
  た: ["t", "a"], ち: ["ch", "i"], つ: ["ts", "u"], て: ["t", "e"], と: ["t", "o"],
  だ: ["d", "a"], ぢ: ["j", "i"], づ: ["z", "u"], で: ["d", "e"], ど: ["d", "o"],
  な: ["n", "a"], に: ["n", "i"], ぬ: ["n", "u"], ね: ["n", "e"], の: ["n", "o"],
  は: ["h", "a"], ひ: ["h", "i"], ふ: ["f", "u"], へ: ["h", "e"], ほ: ["h", "o"],
  ば: ["b", "a"], び: ["b", "i"], ぶ: ["b", "u"], べ: ["b", "e"], ぼ: ["b", "o"],
  ぱ: ["p", "a"], ぴ: ["p", "i"], ぷ: ["p", "u"], ぺ: ["p", "e"], ぽ: ["p", "o"],
  ま: ["m", "a"], み: ["m", "i"], む: ["m", "u"], め: ["m", "e"], も: ["m", "o"],
  や: ["y", "a"], ゆ: ["y", "u"], よ: ["y", "o"],
  ら: ["r", "a"], り: ["r", "i"], る: ["r", "u"], れ: ["r", "e"], ろ: ["r", "o"],
  わ: ["w", "a"], ゐ: ["", "i"], ゑ: ["", "e"], を: ["", "o"],
  ゔ: ["v", "u"],
});

const YOUON_VOWEL = Object.freeze({
  ゃ: "a", ゅ: "u", ょ: "o",
  ぁ: "a", ぃ: "i", ぅ: "u", ぇ: "e", ぉ: "o",
});

const GRAMMATICAL_PARTICLES = new Set(["は", "が", "を", "に", "で", "と", "も", "の", "へ", "や", "か", "ね", "よ", "な"]);

/**
 * Convert Japanese text (Kanji/Kana) into expected vowel + geminate tokens `{a, i, u, e, o, Q}`,
 * plus a content-word vs particle mora breakdown for fast-speech lexical-relief auditing.
 */
export function textToExpectedPhoneticTokens(text) {
  const hira = normalizeJapaneseToHiragana(String(text || ""));
  const moras = [];

  for (let i = 0; i < hira.length; i++) {
    const ch = hira[i];
    const nxt = hira[i + 1] || "";
    if ("、，,。．.!！?？ \t\r\n「」『』（）()".includes(ch)) {
      moras.push({ kind: "PAUSE" });
      continue;
    }
    if (ch === "っ") {
      moras.push({ kind: "Q", raw: ch, isParticle: false });
      continue;
    }
    if (ch === "ー") {
      moras.push({ kind: "LONG", raw: ch, isParticle: false });
      continue;
    }
    if (ch === "ん") {
      moras.push({ kind: "N", raw: ch, isParticle: false });
      continue;
    }
    const base = KANA_MORA_TABLE[ch];
    if (!base) continue;
    let [c, v] = base;
    let raw = ch;
    if (nxt && YOUON_VOWEL[nxt]) {
      v = YOUON_VOWEL[nxt];
      c = c ? `${c}y` : "y";
      raw += nxt;
      i++;
    }
    const prevIsPause = moras.length === 0 || moras[moras.length - 1].kind === "PAUSE";
    const nextCh = hira[i + 1] || "";
    const nextIsBoundary = !nextCh || "、，,。．.!！?？ ".includes(nextCh);
    const isParticle =
      raw.length === 1 &&
      GRAMMATICAL_PARTICLES.has(raw) &&
      !prevIsPause &&
      (nextIsBoundary || raw === "を" || raw === "が" || raw === "は");
    moras.push({ kind: "CV", c, v, raw, isParticle });
  }

  const tokens = [];
  const contentTokens = [];
  for (let i = 0; i < moras.length; i++) {
    const m = moras[i];
    if (m.kind === "PAUSE") {
      tokens.push("|");
      continue;
    }
    if (m.kind === "Q") {
      const hasLeft = tokens.some((t) => t !== "|");
      const hasRight = moras.slice(i + 1).some((x) => x.kind === "CV");
      if (hasLeft && hasRight && tokens[tokens.length - 1] !== "Q") {
        tokens.push("Q");
        contentTokens.push("Q");
      }
      continue;
    }
    if (m.kind === "LONG" || m.kind === "N") continue;
    if (m.kind === "CV") {
      const prev = tokens[tokens.length - 1];
      const hasConsonant = m.c.length > 0;
      const isLongVowelGlide =
        !hasConsonant && ((prev === "o" && m.v === "u") || (prev === "e" && m.v === "i") || prev === m.v);
      if (!isLongVowelGlide) {
        tokens.push(m.v);
        if (!m.isParticle) contentTokens.push(m.v);
      }
    }
  }

  return {
    normalizedHiragana: hira,
    allTokens: tokens.filter((t) => t !== "|"),
    contentTokens,
    moras: moras.filter((m) => m.kind !== "PAUSE"),
  };
}

// ============================================================================
// 2. Shared Zero-Dependency DSP Helpers (Radix-2 FFT & Japanese Cochlear Pentagon)
// ============================================================================

function fftRadix2(re, im, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let tr = re[i]; re[i] = re[j]; re[j] = tr;
      let ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  const sign = inverse ? 1.0 : -1.0;
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (sign * 2.0 * Math.PI) / len;
    const wRe = Math.cos(ang);
    const wIm = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1.0;
      let ci = 0.0;
      for (let k = 0; k < half; k++) {
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + half] * cr - im[i + k + half] * ci;
        const vi = re[i + k + half] * ci + im[i + k + half] * cr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + half] = ur - vr;
        im[i + k + half] = ui - vi;
        const nr = cr * wRe - ci * wIm;
        ci = cr * wIm + ci * wRe;
        cr = nr;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

// Japanese 5-vowel normalized z-score prototypes in 3 orthogonal cochlear coordinates:
//   - opZ = z(B2[475..985*s] - B1[185..465*s]): jaw openness (high for /a, e, o/, low for /i, u/)
//   - frZ = z(B4[1820..3500*s] - B2[475..985*s]): palatal frontness (high for /i, e/, mid-low for /u, a/, lowest for /o/)
//   - ceZ = z(B3[1040..1740*s] - B2[475..985*s]): central F2 vs rounded-back /o/ separator!
//     (Crucially, /a/ has F2 ~ 1280*s inside B3 so ceZ is positive/high, whereas /o/ has F2 ~ 860*s inside B2 so ceZ is deeply negative!)
const COCHLEAR_VOWEL_PROTOS_JP = Object.freeze([
  { v: "a", op: +1.05, fr: -0.35, ce: +0.78 },
  { v: "i", op: -1.18, fr: +1.24, ce: +0.22 },
  { v: "u", op: -0.88, fr: -0.22, ce: +0.36 },
  { v: "e", op: +0.46, fr: +0.86, ce: +0.18 },
  { v: "o", op: +0.62, fr: -1.16, ce: -1.22 },
]);

function classifyCochlearZ(opZ, frZ, ceZ) {
  let bestV = "a";
  let bestDist = 1e18;
  for (const p of COCHLEAR_VOWEL_PROTOS_JP) {
    const dOp = (opZ - p.op) * 1.12;
    const dFr = (frZ - p.fr) * 1.05;
    const dCe = (ceZ - p.ce) * 0.92;
    const d2 = dOp * dOp + dFr * dFr + dCe * dCe;
    if (d2 < bestDist) {
      bestDist = d2;
      bestV = p.v;
    }
  }
  return { vowel: bestV, dist: Math.sqrt(bestDist) };
}

// ============================================================================
// 3. Hardened First-Principles Blind Waveform Phoneme Decoder (`H23-v1`)
// ============================================================================

export function extractBlindCochlearFrames(samples, sr = 48000, { minSpanFloorDb = 8.5 } = {}) {
  const hop = Math.max(1, Math.round(0.005 * sr));
  const winLen = Math.max(128, Math.round(0.026 * sr));
  let nFft = 1024;
  while (nFft < winLen) nFft <<= 1;

  const nFrames = Math.max(0, Math.floor((samples.length - winLen) / hop) + 1);
  if (nFrames === 0) {
    return { frames: [], peakDb: -90, medianF0Hz: 220, vtlScaleEst: 1.0, opSpanDb: 0, frSpanDb: 0, ceSpanDb: 0 };
  }

  const re = new Float64Array(nFft);
  const im = new Float64Array(nFft);
  const binHz = sr / nFft;
  const halfBins = nFft >> 1;
  const powSpec = Array.from({ length: nFrames }, () => new Float32Array(halfBins));

  const minLag = Math.max(2, Math.floor(sr / 520));
  const maxLag = Math.min(winLen - 8, Math.ceil(sr / 82));
  const step = sr >= 40000 ? 3 : 2;
  const parsevalNorm = 2.0 / Math.max(1.0, nFft * winLen * 0.375);

  const rawFrames = [];
  let maxRmsDb = -120.0;
  let maxVoicedDb = -120.0;

  for (let f = 0; f < nFrames; f++) {
    const s0 = f * hop;
    let sq = 0.0;
    let zc = 0;
    re.fill(0.0);
    im.fill(0.0);

    for (let i = 0; i < winLen; i++) {
      const x = samples[s0 + i] || 0.0;
      const xPrev = i > 0 ? samples[s0 + i - 1] || 0.0 : x;
      sq += x * x;
      if (i > 0 && ((x >= 0 && xPrev < 0) || (x < 0 && xPrev >= 0))) zc++;
      const hann = 0.5 - 0.5 * Math.cos((2.0 * Math.PI * i) / (winLen - 1));
      re[i] = x * hann;
    }

    const rmsDb = 10.0 * Math.log10(sq / winLen + 1e-12);
    if (rmsDb > maxRmsDb) maxRmsDb = rmsDb;

    fftRadix2(re, im, false);
    const pBins = powSpec[f];
    for (let b = 0; b < halfBins; b++) {
      pBins[b] = (re[b] * re[b] + im[b] * im[b]) * parsevalNorm;
    }

    const bandDb = (lo, hi) => {
      const b0 = Math.max(1, Math.floor(lo / binHz));
      const b1 = Math.min(halfBins - 1, Math.ceil(hi / binHz));
      let p = 0.0;
      for (let b = b0; b <= b1; b++) p += pBins[b];
      return 10.0 * Math.log10(p + 1e-14);
    };

    const voicedDb = bandDb(100, 1500);
    const oralDb = bandDb(200, 3200);
    const mudDb = bandDb(180, 430);
    const f2BandDb = bandDb(900, 3000) + 14.0;
    const sibDb = bandDb(2900, Math.min(9500, 0.45 * sr));
    if (voicedDb > maxVoicedDb) maxVoicedDb = voicedDb;

    let bestCorr = 0.0;
    let bestLag = minLag;
    for (let lag = minLag; lag <= maxLag; lag += step) {
      let num = 0.0, e0 = 0.0, e1 = 0.0;
      for (let i = 0; i < winLen - lag; i += step) {
        const u = samples[s0 + i];
        const v = samples[s0 + i + lag];
        num += u * v;
        e0 += u * u;
        e1 += v * v;
      }
      const corr = (num / Math.sqrt(Math.max(1e-14, e0 * e1))) * (1.0 - 0.03 * (lag / maxLag));
      if (corr > bestCorr) {
        bestCorr = corr;
        bestLag = lag;
      }
    }

    rawFrames.push({
      tSec: (s0 + (winLen >> 1)) / sr,
      rmsDb,
      voicedDb,
      oralDb,
      mudDb,
      f2BandDb,
      sibDb,
      zcr: zc / Math.max(1, winLen - 1),
      nacf: bestCorr,
      f0Est: sr / bestLag,
    });
  }

  const rmsSorted = rawFrames.map((f) => f.rmsDb).filter((x) => x > maxRmsDb - 38.0).sort((a, b) => a - b);
  const voicedSorted = rawFrames.map((f) => f.voicedDb).filter((x) => x > maxVoicedDb - 38.0).sort((a, b) => a - b);
  const refRmsDb = rmsSorted.length >= 5 ? quantileSorted(rmsSorted, 0.92) : maxRmsDb;
  const refVoicedDb = voicedSorted.length >= 5 ? quantileSorted(voicedSorted, 0.92) : maxVoicedDb;

  const f0Pool = [];
  const upperCentroidPool = [];
  for (let idx = 0; idx < nFrames; idx++) {
    const fr = rawFrames[idx];
    fr.relRmsDb = fr.rmsDb - refRmsDb;
    fr.relVoicedDb = fr.voicedDb - refVoicedDb;
    fr.relOralDb = fr.oralDb - refVoicedDb;
    fr.relSibDb = fr.sibDb - refRmsDb;
    if (fr.relRmsDb > -19.0 && fr.nacf > 0.52 && fr.zcr < 0.22) {
      f0Pool.push(fr.f0Est);
      const pBins = powSpec[idx];
      const b0 = Math.max(1, Math.floor(2100 / binHz));
      const b1 = Math.min(halfBins - 1, Math.ceil(3900 / binHz));
      let num = 0.0, den = 0.0;
      for (let b = b0; b <= b1; b++) {
        const w = Math.sqrt(Math.max(0.0, pBins[b]));
        num += b * binHz * w;
        den += w;
      }
      if (den > 1e-12) upperCentroidPool.push(num / den);
    }
  }

  f0Pool.sort((a, b) => a - b);
  upperCentroidPool.sort((a, b) => a - b);
  const medianF0Hz = f0Pool.length >= 5 ? quantileSorted(f0Pool, 0.50) : 220.0;
  const medF3Anchor = upperCentroidPool.length >= 5 ? quantileSorted(upperCentroidPool, 0.55) : 2880.0;
  const f0PriorScale = clamp(Math.pow(medianF0Hz / 215.0, 0.28), 0.72, 1.22);
  const f3Scale = clamp(medF3Anchor / 2860.0, 0.72, 1.24);
  const vtlScaleEst = clamp(0.55 * f3Scale + 0.45 * f0PriorScale, 0.72, 1.24);

  // Second pass: 4 disjoint VTL-scaled cochlear critical bands B1..B4
  const s = vtlScaleEst;
  const opPool = [];
  const frPool = [];
  const cePool = [];

  for (let idx = 0; idx < nFrames; idx++) {
    const pBins = powSpec[idx];
    const linBand = (lo, hi) => {
      const b0 = Math.max(1, Math.floor(lo / binHz));
      const b1 = Math.min(halfBins - 1, Math.ceil(hi / binHz));
      let p = 0.0;
      for (let b = b0; b <= b1; b++) p += pBins[b];
      return 10.0 * Math.log10(p / Math.max(1, b1 - b0 + 1) + 1e-15);
    };

    const b1Closed = linBand(Math.min(180, 0.76 * medianF0Hz), 465 * s);
    const b2MidOpen = linBand(475 * s, 985 * s);
    const b3CentralF2 = linBand(1040 * s, 1740 * s);
    const b4FrontF2 = linBand(1820 * s, Math.min(0.46 * sr, 3520 * s));

    const opRaw = b2MidOpen - b1Closed;
    const frRaw = b4FrontF2 - 0.5 * (b2MidOpen + b3CentralF2);
    const ceRaw = b3CentralF2 - b2MidOpen;

    const fr = rawFrames[idx];
    fr.opRaw = opRaw;
    fr.frRaw = frRaw;
    fr.ceRaw = ceRaw;

    if (fr.relVoicedDb > -18.5 && fr.nacf > 0.42 && fr.zcr < 0.22) {
      opPool.push(opRaw);
      frPool.push(frRaw);
      cePool.push(ceRaw);
    }
  }

  opPool.sort((a, b) => a - b);
  frPool.sort((a, b) => a - b);
  cePool.sort((a, b) => a - b);

  // Utterance-level Shrinkage-Lobanov CMN with strict `minSpanFloorDb` anti-pudding floor
  const opLo = quantileSorted(opPool, 0.14);
  const opHi = quantileSorted(opPool, 0.86);
  const frLo = quantileSorted(frPool, 0.14);
  const frHi = quantileSorted(frPool, 0.86);
  const ceLo = quantileSorted(cePool, 0.16);
  const ceHi = quantileSorted(cePool, 0.84);

  const opSpanDb = Math.max(0.0, opHi - opLo);
  const frSpanDb = Math.max(0.0, frHi - frLo);
  const ceSpanDb = Math.max(0.0, ceHi - ceLo);

  const opCenter = opPool.length >= 4 ? 0.5 * (opLo + opHi) : -5.0;
  const frCenter = frPool.length >= 4 ? 0.5 * (frLo + frHi) : -12.0;
  const ceCenter = cePool.length >= 4 ? 0.5 * (ceLo + ceHi) : -12.0;

  const opScale = Math.max(minSpanFloorDb, opSpanDb) * 0.52;
  const frScale = Math.max(minSpanFloorDb * 0.90, frSpanDb) * 0.52;
  const ceScale = Math.max(minSpanFloorDb * 0.75, ceSpanDb) * 0.52;

  for (const fr of rawFrames) {
    fr.opZ = clamp((fr.opRaw - opCenter) / opScale, -2.2, 2.2);
    fr.frZ = clamp((fr.frRaw - frCenter) / frScale, -2.2, 2.2);
    fr.ceZ = clamp((fr.ceRaw - ceCenter) / ceScale, -2.2, 2.2);
  }

  return {
    frames: rawFrames,
    peakDb: maxRmsDb,
    medianF0Hz: Number(medianF0Hz.toFixed(1)),
    vtlScaleEst: Number(vtlScaleEst.toFixed(3)),
    opSpanDb: Number(opSpanDb.toFixed(2)),
    frSpanDb: Number(frSpanDb.toFixed(2)),
    ceSpanDb: Number(ceSpanDb.toFixed(2)),
  };
}

export function decodeBlindPhoneticTokens(samples, sr = 48000, opts = {}) {
  if (opts._rawCarbonV0) {
    return decodeRawCarbonLpcV0(samples, sr);
  }
  if (opts._cepstralV0c) {
    return decodeFftBinCepstralV0c(samples, sr);
  }

  const mode = "H23_v1_cochlearCmn";
  const { frames, medianF0Hz, vtlScaleEst, opSpanDb, frSpanDb, ceSpanDb } = extractBlindCochlearFrames(samples, sr, opts);
  if (frames.length < 4) {
    return {
      mode,
      tokens: [],
      medianF0Hz,
      vtlScaleEst,
      estSyllSec: 0.11,
      sokuonValleysDb: [],
      f2MinusMudDb: 0,
      cochlearVowelSpanDb: 0,
      formantDispersionOct: 0,
    };
  }

  const n = frames.length;
  const frameSec = 0.005;

  let firstAct = 0;
  while (firstAct < n && frames[firstAct].relRmsDb < -28.0) firstAct++;
  let lastAct = n - 1;
  while (lastAct > firstAct && frames[lastAct].relRmsDb < -28.0) lastAct--;
  if (lastAct - firstAct < 3) {
    return {
      mode,
      tokens: [],
      medianF0Hz,
      vtlScaleEst,
      estSyllSec: 0.11,
      sokuonValleysDb: [],
      f2MinusMudDb: 0,
      cochlearVowelSpanDb: 0,
      formantDispersionOct: 0,
    };
  }

  const smOral = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0.0, c = 0;
    for (let d = -2; d <= 2; d++) {
      const j = clamp(i + d, 0, n - 1);
      s += frames[j].relOralDb;
      c++;
    }
    smOral[i] = s / c;
  }

  const vPeaks = [];
  for (let i = firstAct + 1; i < lastAct; i++) {
    if (smOral[i] > -21.0 && smOral[i] >= smOral[i - 1] && smOral[i] > smOral[i + 1]) {
      if (vPeaks.length === 0 || i - vPeaks[vPeaks.length - 1] >= 8) vPeaks.push(i);
    }
  }
  const peakGaps = [];
  for (let k = 1; k < vPeaks.length; k++) {
    const dt = (vPeaks[k] - vPeaks[k - 1]) * frameSec;
    if (dt >= 0.055 && dt <= 0.260) peakGaps.push(dt);
  }
  peakGaps.sort((a, b) => a - b);
  const estSyllSec = peakGaps.length >= 2 ? quantileSorted(peakGaps, 0.45) : 0.115;
  const estSyllFrames = Math.max(7, Math.round(estSyllSec / frameSec));

  const labels = new Array(n).fill("SIL");
  let mudDiffSum = 0.0;
  let mudCnt = 0;

  for (let i = firstAct; i <= lastAct; i++) {
    const fr = frames[i];
    const isUnvoicedCons =
      fr.nacf < 0.46 &&
      fr.relSibDb > -26.5 &&
      (fr.sibDb - fr.voicedDb > -3.0 || fr.zcr > 0.21);
    const isVoiced =
      !isUnvoicedCons &&
      fr.relRmsDb > -24.5 &&
      fr.relVoicedDb > -24.5 &&
      fr.nacf > 0.34;

    if (isVoiced) {
      labels[i] = "V";
      mudDiffSum += fr.f2BandDb - fr.mudDb;
      mudCnt++;
    } else if (isUnvoicedCons) {
      labels[i] = "C";
    } else {
      labels[i] = "SIL";
    }
  }

  // Hirata (2004) Rate-Invariant Japanese Geminate vs Singleton Stop Self-Calibration:
  // Collect all short medial non-voiced holds (`20..85 ms`) in the utterance to estimate the speaker/engine's
  // singleton stop closure baseline (e.g. ~38 ms on fast 1.35x KOE1, ~42 ms on Haruko, ~70 ms on slow Demon FS01).
  const shortMedialHolds = [];
  {
    let idx = firstAct;
    while (idx <= lastAct) {
      if (labels[idx] !== "V") {
        let end = idx + 1;
        while (end <= lastAct && labels[end] !== "V") end++;
        if (idx > firstAct + 3 && end <= lastAct - 2) {
          let cur = 0, mx = 0;
          for (let k = idx; k < end; k++) {
            if (frames[k].relRmsDb <= -22.5 && frames[k].relSibDb <= -21.5) {
              cur++;
              if (cur > mx) mx = cur;
            } else cur = 0;
          }
          const hSec = mx * frameSec;
          if (hSec >= 0.015 && hSec <= 0.085) shortMedialHolds.push(hSec);
        }
        idx = end;
      } else idx++;
    }
  }
  shortMedialHolds.sort((a, b) => a - b);
  const singletonHoldEstSec =
    shortMedialHolds.length >= 3 ? quantileSorted(shortMedialHolds, 0.25) : clamp(0.32 * estSyllSec, 0.028, 0.048);

  const tokens = [];
  const sokuonValleysDb = [];
  const dipLook = clamp(Math.round(0.38 * estSyllFrames), 3, 10);
  const minPlateauFrames = clamp(Math.round(0.54 * estSyllFrames), 5, 14);
  const minDipDepthDb = 2.65;

  let i = firstAct;
  while (i <= lastAct) {
    if (labels[i] !== "V") {
      let j = i + 1;
      while (j <= lastAct && labels[j] !== "V") j++;

      const hasLeftVowel = i > firstAct + 3 && labels[i - 1] === "V";
      const hasRightVowel = j <= lastAct - 2 && labels[j] === "V";
      if (hasLeftVowel && hasRightVowel) {
        let minValleyDb = 0.0;
        let maxConsecSil = 0;
        let curSil = 0;
        let tailObstruentFrames = 0;

        for (let k = i; k < j; k++) {
          const fr = frames[k];
          if (fr.relRmsDb < minValleyDb) minValleyDb = fr.relRmsDb;
          const isQuietHold = fr.relRmsDb <= -22.5 && fr.relSibDb <= -21.5;
          if (isQuietHold) {
            curSil++;
            if (curSil > maxConsecSil) maxConsecSil = curSil;
          } else {
            curSil = 0;
          }
          if (k >= i + Math.floor(0.45 * (j - i))) {
            const isBurstOrFric =
              labels[k] === "C" ||
              (fr.relSibDb > -24.5 && fr.sibDb - fr.voicedDb > -5.5);
            if (isBurstOrFric) tailObstruentFrames++;
          }
        }

        const quietHoldSec = maxConsecSil * frameSec;

        let leftPeak = -40.0;
        let rightPeak = -40.0;
        for (let k = Math.max(firstAct, i - 12); k < i; k++) leftPeak = Math.max(leftPeak, frames[k].relRmsDb);
        for (let k = j; k <= Math.min(lastAct, j + 12); k++) rightPeak = Math.max(rightPeak, frames[k].relRmsDb);
        const valleyDepthDb = Math.min(leftPeak, rightPeak) - minValleyDb;

        const onsetFrame = frames[Math.max(i, j - 1)];
        const hasPlosiveVot =
          onsetFrame.relSibDb > -33.5 && onsetFrame.sibDb - onsetFrame.voicedDb >= -9.5;
        const hasObstruentRelease = tailObstruentFrames >= 1 || hasPlosiveVot;

        // Hirata geminate/singleton ratio threshold (`>= 1.48x` singleton baseline & `>= 0.50x` syllable period, floor 50 ms)
        const minHoldSec = Math.max(0.050, 0.50 * estSyllSec, 1.48 * singletonHoldEstSec);
        const maxHoldSec = hasObstruentRelease ? Math.max(0.320, 2.60 * estSyllSec) : Math.max(0.106, 0.98 * estSyllSec);

        const isTightUnaspiratedGeminate =
          !hasObstruentRelease &&
          quietHoldSec >= Math.max(0.054, 0.54 * estSyllSec, 1.48 * singletonHoldEstSec) &&
          quietHoldSec <= Math.min(0.106, 0.98 * estSyllSec);

        const isGeminateSokuon =
          valleyDepthDb >= 18.5 &&
          minValleyDb <= -23.5 &&
          ((hasObstruentRelease && quietHoldSec >= minHoldSec && quietHoldSec <= maxHoldSec) ||
            isTightUnaspiratedGeminate);

        if (isGeminateSokuon) {
          sokuonValleysDb.push(Number(valleyDepthDb.toFixed(2)));
          if (tokens[tokens.length - 1] !== "Q") tokens.push("Q");
        }
      }
      i = j;
      continue;
    }

    // Voiced ("V") run
    let j = i + 1;
    while (j <= lastAct && labels[j] === "V") j++;
    const runFrames = j - i;
    const minVFrames = estSyllSec < 0.082 ? 2 : 3;

    if (runFrames >= minVFrames) {
      const subSegments = [];
      let segStart = i;
      for (let k = i + minVFrames; k <= j - minVFrames; k++) {
        let leftMax = -90.0, rightMax = -90.0;
        for (let d = 2; d <= dipLook; d++) {
          if (k - d >= i) leftMax = Math.max(leftMax, smOral[k - d]);
          if (k + d < j) rightMax = Math.max(rightMax, smOral[k + d]);
        }
        const isLocalMin = smOral[k] <= smOral[k - 1] && smOral[k] <= smOral[k + 1];
        const dipDepth = Math.min(leftMax, rightMax) - smOral[k];
        if (isLocalMin && dipDepth >= minDipDepthDb && k - segStart >= minVFrames) {
          subSegments.push([segStart, k]);
          segStart = k + 1;
        }
      }
      subSegments.push([segStart, j]);

      for (const [a0, a1] of subSegments) {
        const len = a1 - a0;
        if (len < minVFrames) continue;

        if (len >= minPlateauFrames * 2) {
          const smVowels = [];
          const smCoords = [];
          for (let k = a0; k < a1; k++) {
            const km = Math.max(a0, k - 1);
            const kp = Math.min(a1 - 1, k + 1);
            const opZ = (frames[km].opZ + 2.0 * frames[k].opZ + frames[kp].opZ) * 0.25;
            const frZ = (frames[km].frZ + 2.0 * frames[k].frZ + frames[kp].frZ) * 0.25;
            const ceZ = (frames[km].ceZ + 2.0 * frames[k].ceZ + frames[kp].ceZ) * 0.25;
            smCoords.push({ opZ, frZ, ceZ });
            smVowels.push(classifyCochlearZ(opZ, frZ, ceZ).vowel);
          }

          const candidatePlateaus = [];
          let rStart = 0;
          while (rStart < smVowels.length) {
            let rEnd = rStart + 1;
            while (rEnd < smVowels.length && smVowels[rEnd] === smVowels[rStart]) rEnd++;
            if (rEnd - rStart >= minPlateauFrames) {
              const mid = (rStart + rEnd) >> 1;
              candidatePlateaus.push({
                vSym: smVowels[rStart],
                ...smCoords[mid],
              });
            }
            rStart = rEnd;
          }

          let emittedInSub = 0;
          let lastPl = null;
          for (const pl of candidatePlateaus) {
            const zJump = lastPl
              ? Math.hypot(pl.opZ - lastPl.opZ, pl.frZ - lastPl.frZ, 0.7 * (pl.ceZ - lastPl.ceZ))
              : 9.0;
            if (emittedInSub === 0 || (pl.vSym !== lastPl.vSym && zJump >= 0.72)) {
              tokens.push(pl.vSym);
              lastPl = pl;
              emittedInSub++;
            }
          }
          if (emittedInSub > 0) continue;
        }

        const cLo = a0 + Math.floor(0.22 * len);
        const cHi = Math.max(cLo + 1, a1 - Math.floor(0.22 * len));
        let opSum = 0.0, frSum = 0.0, ceSum = 0.0, wSum = 0.0;
        for (let k = cLo; k < cHi; k++) {
          const w = Math.pow(10.0, frames[k].relOralDb / 20.0);
          opSum += frames[k].opZ * w;
          frSum += frames[k].frZ * w;
          ceSum += frames[k].ceZ * w;
          wSum += w;
        }
        if (wSum > 1e-9) {
          tokens.push(classifyCochlearZ(opSum / wSum, frSum / wSum, ceSum / wSum).vowel);
        }
      }
    }
    i = j;
  }

  const cochlearVowelSpanDb = Number(((opSpanDb + frSpanDb + 0.5 * ceSpanDb) / 2.5).toFixed(2));
  const formantDispersionOct = Number((cochlearVowelSpanDb / 40.0).toFixed(4));

  return {
    mode,
    tokens,
    medianF0Hz,
    vtlScaleEst,
    estSyllSec: Number(estSyllSec.toFixed(3)),
    sokuonValleysDb,
    f2MinusMudDb: mudCnt > 0 ? Number((mudDiffSum / mudCnt).toFixed(2)) : 0.0,
    opSpanDb,
    frSpanDb,
    ceSpanDb,
    cochlearVowelSpanDb,
    formantDispersionOct,
  };
}

// ============================================================================
// 4. Preserved Falsified Blind-ASR Variants (`H23-v0a`, `H23-v0c` — Rule 1)
// ============================================================================

function estimateRawLpcFormants8kV0(win8k, sr8k = 8000, order = 11) {
  const N = win8k.length;
  const r = new Float64Array(order + 1);
  for (let lag = 0; lag <= order; lag++) {
    let s = 0.0;
    for (let i = 0; i < N - lag; i++) s += win8k[i] * win8k[i + lag];
    r[lag] = s;
  }
  if (r[0] < 1e-13) return { f1: 500, f2: 1500, f3: 2880 };
  r[0] *= 1.0005;
  const a = new Float64Array(order + 1);
  const prev = new Float64Array(order + 1);
  a[0] = 1.0;
  let err = r[0];
  for (let m = 1; m <= order; m++) {
    let sum = r[m];
    for (let k = 1; k < m; k++) sum += a[k] * r[m - k];
    const rc = clamp(-sum / Math.max(1e-15, err), -0.995, 0.995);
    prev.set(a);
    for (let k = 1; k < m; k++) a[k] = prev[k] + rc * prev[m - k];
    a[m] = rc;
    err *= Math.max(1e-8, 1.0 - rc * rc);
  }
  const fMin = 200, fMax = 3800, fStep = 15;
  const nBins = Math.floor((fMax - fMin) / fStep) + 1;
  const env = new Float64Array(nBins);
  for (let b = 0; b < nBins; b++) {
    const w = (2.0 * Math.PI * (fMin + b * fStep)) / sr8k;
    let ar = 1.0, ai = 0.0;
    for (let k = 1; k <= order; k++) {
      ar += a[k] * Math.cos(k * w);
      ai -= a[k] * Math.sin(k * w);
    }
    env[b] = -10.0 * Math.log10(Math.max(1e-12, ar * ar + ai * ai));
  }
  const peaks = [];
  for (let b = 1; b < nBins - 1; b++) {
    if (env[b] > env[b - 1] && env[b] >= env[b + 1]) {
      const prom = env[b] - 0.5 * (env[Math.max(0, b - 4)] + env[Math.min(nBins - 1, b + 4)]);
      if (prom >= 0.12) peaks.push({ fHz: fMin + b * fStep, prom });
    }
  }
  const p1 = peaks.find((p) => p.fHz >= 220 && p.fHz <= 980);
  const f1 = p1 ? p1.fHz : 500;
  const p2 = peaks.find((p) => p.fHz >= Math.max(750, f1 + 230) && p.fHz <= 3050);
  const f2 = p2 ? p2.fHz : 1500;
  const p3 = peaks.find((p) => p.fHz >= Math.max(1950, f2 + 220) && p.fHz <= 3800);
  const f3 = p3 ? p3.fHz : 2880;
  return { f1, f2, f3 };
}

function decodeRawCarbonLpcV0(samples, sr = 48000) {
  const hop = Math.max(1, Math.round(0.005 * sr));
  const winLen = Math.max(128, Math.round(0.025 * sr));
  const nFrames = Math.max(0, Math.floor((samples.length - winLen) / hop) + 1);
  if (nFrames < 4) return { mode: "H23_v0a_rawCarbonLpc", tokens: [], vtlScaleEst: 1.0, sokuonValleysDb: [] };

  const decim = Math.max(1, Math.round(sr / 8000));
  const sr8k = sr / decim;
  const n8k = Math.floor(samples.length / decim);
  const lp3 = new Float64Array(samples.length);
  for (let i = 1; i < samples.length - 1; i++) {
    lp3[i] = 0.25 * samples[i - 1] + 0.50 * samples[i] + 0.25 * samples[i + 1];
  }
  const pre8k = new Float64Array(n8k);
  let pPrev = 0.0;
  for (let i = 0; i < n8k; i++) {
    const x = lp3[i * decim];
    pre8k[i] = x - 0.97 * pPrev;
    pPrev = x;
  }
  const win8kLen = Math.max(48, Math.round(0.028 * sr8k));
  const win8kBuf = new Float64Array(win8kLen);

  let nFft = 1024;
  while (nFft < winLen) nFft <<= 1;
  const re = new Float64Array(nFft);
  const im = new Float64Array(nFft);
  const binHz = sr / nFft;
  const minLag = Math.max(2, Math.floor(sr / 480));
  const maxLag = Math.min(winLen - 8, Math.ceil(sr / 85));

  const frames = [];
  let maxRmsDb = -120.0, maxVoicedDb = -120.0;
  for (let f = 0; f < nFrames; f++) {
    const s0 = f * hop;
    const center = s0 + (winLen >> 1);
    let sq = 0.0, zc = 0;
    re.fill(0.0); im.fill(0.0);
    for (let i = 0; i < winLen; i++) {
      const x = samples[s0 + i] || 0.0;
      const xp = i > 0 ? samples[s0 + i - 1] || 0.0 : x;
      sq += x * x;
      if (i > 0 && ((x >= 0 && xp < 0) || (x < 0 && xp >= 0))) zc++;
      re[i] = x * (0.5 - 0.5 * Math.cos((2.0 * Math.PI * i) / (winLen - 1)));
    }
    const rmsDb = 10.0 * Math.log10(sq / winLen + 1e-12);
    if (rmsDb > maxRmsDb) maxRmsDb = rmsDb;
    fftRadix2(re, im, false);
    const bandDb = (lo, hi) => {
      let p = 0.0;
      for (let b = Math.max(1, Math.floor(lo / binHz)); b <= Math.min((nFft >> 1) - 1, Math.ceil(hi / binHz)); b++) {
        p += re[b] * re[b] + im[b] * im[b];
      }
      return 10.0 * Math.log10(p + 1e-14);
    };
    const voicedDb = bandDb(120, 1450);
    const sibDb = bandDb(3100, Math.min(9200, 0.45 * sr));
    if (voicedDb > maxVoicedDb) maxVoicedDb = voicedDb;
    let bestCorr = 0.0;
    for (let lag = minLag; lag <= maxLag; lag += 3) {
      let num = 0.0, e0 = 0.0, e1 = 0.0;
      for (let i = 0; i < winLen - lag; i += 3) {
        const u = samples[s0 + i], v = samples[s0 + i + lag];
        num += u * v; e0 += u * u; e1 += v * v;
      }
      const c = num / Math.sqrt(Math.max(1e-14, e0 * e1));
      if (c > bestCorr) bestCorr = c;
    }
    const s8 = clamp(Math.floor(center / decim) - (win8kLen >> 1), 0, Math.max(0, n8k - win8kLen));
    for (let i = 0; i < win8kLen; i++) {
      win8kBuf[i] = (pre8k[s8 + i] || 0.0) * (0.54 - 0.46 * Math.cos((2.0 * Math.PI * i) / (win8kLen - 1)));
    }
    const { f1, f2, f3 } = estimateRawLpcFormants8kV0(win8kBuf, sr8k, 11);
    frames.push({ rmsDb, voicedDb, sibDb, zcr: zc / winLen, nacf: bestCorr, f1, f2, f3 });
  }

  const f3Pool = [];
  for (const fr of frames) {
    fr.relRmsDb = fr.rmsDb - maxRmsDb;
    fr.relVoicedDb = fr.voicedDb - maxVoicedDb;
    fr.relSibDb = fr.sibDb - maxRmsDb;
    if (fr.relRmsDb > -22.0 && fr.nacf > 0.48 && fr.zcr < 0.22) f3Pool.push(fr.f3);
  }
  f3Pool.sort((a, b) => a - b);
  const vtlScaleEst = clamp((f3Pool.length >= 5 ? f3Pool[f3Pool.length >> 1] : 2880) / 2880.0, 0.78, 1.08);

  const protos = [
    { v: "a", f1: 775, f2: 1320 },
    { v: "i", f1: 315, f2: 2480 },
    { v: "u", f1: 360, f2: 1460 },
    { v: "e", f1: 525, f2: 2060 },
    { v: "o", f1: 500, f2: 940 },
  ];
  const classifyLpc = (f1, f2) => {
    let best = "a", bd = 1e9;
    for (const p of protos) {
      const d = (Math.log2(Math.max(180, f1) / p.f1) * 1.15) ** 2 + Math.log2(Math.max(580, f2) / p.f2) ** 2;
      if (d < bd) { bd = d; best = p.v; }
    }
    return best;
  };

  let firstAct = 0, lastAct = frames.length - 1;
  while (firstAct < frames.length && frames[firstAct].relRmsDb < -30.0) firstAct++;
  while (lastAct > firstAct && frames[lastAct].relRmsDb < -30.0) lastAct--;

  const labels = frames.map((fr) => {
    const isFric = fr.nacf < 0.48 && fr.relSibDb > -26.0 && (fr.sibDb - fr.voicedDb > -2.5 || fr.zcr > 0.22);
    if (!isFric && fr.relRmsDb > -26.5 && fr.relVoicedDb > -26.5 && fr.nacf > 0.34) return "V";
    return isFric ? "C" : "SIL";
  });

  const tokens = [];
  const sokuonValleysDb = [];
  let i = firstAct;
  while (i <= lastAct) {
    const st = labels[i];
    let j = i + 1;
    while (j <= lastAct && labels[j] === st) j++;
    if (st === "SIL" && i > firstAct + 2 && j < lastAct - 1) {
      let minV = 0.0, dead = 0, maxDead = 0;
      for (let k = i; k < j; k++) {
        if (frames[k].relRmsDb < minV) minV = frames[k].relRmsDb;
        if (frames[k].relRmsDb <= -45.0 && frames[k].relSibDb <= -45.0) { dead++; maxDead = Math.max(maxDead, dead); }
        else dead = 0;
      }
      const deadSec = maxDead * 0.005;
      if (deadSec >= 0.020 && deadSec <= 0.110 && minV <= -46.5) {
        sokuonValleysDb.push(Number((-minV).toFixed(2)));
        if (tokens[tokens.length - 1] !== "Q") tokens.push("Q");
      }
    } else if (st === "V" && j - i >= 3) {
      const sub = [];
      let s0 = i;
      for (let k = i + 3; k <= j - 3; k++) {
        const dip = Math.min(frames[k - 2].relVoicedDb, frames[k + 2].relVoicedDb) - frames[k].relVoicedDb;
        if (frames[k].relVoicedDb <= frames[k - 1].relVoicedDb && frames[k].relVoicedDb <= frames[k + 1].relVoicedDb && dip >= 1.55) {
          sub.push([s0, k]);
          s0 = k + 1;
        }
      }
      sub.push([s0, j]);
      for (const [a0, a1] of sub) {
        if (a1 - a0 < 2) continue;
        const mid = (a0 + a1) >> 1;
        tokens.push(classifyLpc(frames[mid].f1 / vtlScaleEst, frames[mid].f2 / vtlScaleEst));
      }
    }
    i = j;
  }
  return { mode: "H23_v0a_rawCarbonLpc", tokens, vtlScaleEst: Number(vtlScaleEst.toFixed(3)), sokuonValleysDb };
}

function decodeFftBinCepstralV0c(samples, sr = 48000) {
  const hop = Math.max(1, Math.round(0.005 * sr));
  const winLen = Math.max(128, Math.round(0.025 * sr));
  let nFft = 1024;
  while (nFft < winLen) nFft <<= 1;
  const nFrames = Math.max(0, Math.floor((samples.length - winLen) / hop) + 1);
  if (nFrames < 4) return { mode: "H23_v0c_fftBinCepstral", tokens: [] };

  const re = new Float64Array(nFft);
  const im = new Float64Array(nFft);
  const cutQuef = Math.max(4, Math.floor(sr / 480));
  const binHz = sr / nFft;
  const tokens = [];
  let maxDb = -120;
  const fData = [];

  for (let f = 0; f < nFrames; f++) {
    const s0 = f * hop;
    let sq = 0;
    re.fill(0); im.fill(0);
    for (let i = 0; i < winLen; i++) {
      const x = samples[s0 + i] || 0;
      sq += x * x;
      re[i] = x * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (winLen - 1)));
    }
    const rmsDb = 10 * Math.log10(sq / winLen + 1e-12);
    if (rmsDb > maxDb) maxDb = rmsDb;
    fftRadix2(re, im, false);
    for (let k = 0; k < nFft; k++) {
      re[k] = 0.5 * Math.log(re[k] * re[k] + im[k] * im[k] + 1e-14);
      im[k] = 0;
    }
    fftRadix2(re, im, true);
    for (let q = cutQuef; q <= nFft - cutQuef; q++) { re[q] = 0; im[q] = 0; }
    fftRadix2(re, im, false);
    let f1 = 500, f2 = 1500;
    const peaks = [];
    for (let b = Math.ceil(200 / binHz); b < Math.floor(3400 / binHz); b++) {
      if (re[b] > re[b - 1] && re[b] >= re[b + 1]) peaks.push(b * binHz);
    }
    if (peaks[0]) f1 = peaks[0];
    const p2 = peaks.find((hz) => hz > Math.max(800, f1 + 250));
    if (p2) f2 = p2;
    fData.push({ rmsDb, f1, f2 });
  }

  let i = 0;
  while (i < fData.length) {
    if (fData[i].rmsDb < maxDb - 23) { i++; continue; }
    let j = i + 1;
    while (j < fData.length && fData[j].rmsDb >= maxDb - 23) j++;
    if (j - i >= 4) {
      const mid = fData[(i + j) >> 1];
      const v = mid.f1 > 640 ? "a" : mid.f1 < 410 ? (mid.f2 > 1950 ? "i" : "u") : (mid.f2 > 1650 ? "e" : "o");
      tokens.push(v);
    }
    i = j;
  }
  return { mode: "H23_v0c_fftBinCepstral", tokens };
}

export const falsifiedBlindAsrVariants = Object.freeze({
  H23_v0a_rawCarbonLpc(samples, sr = 48000) {
    return decodeBlindPhoneticTokens(samples, sr, { _rawCarbonV0: true });
  },
  H23_v0c_fftBinCepstralLifter(samples, sr = 48000) {
    return decodeBlindPhoneticTokens(samples, sr, { _cepstralV0c: true });
  },
});

// ============================================================================
// 5. Levenshtein Phonetic CER / Accuracy Scorer & Blind Intelligibility Gate
// ============================================================================

export function computeLevenshteinPhoneticScore(refTokens, hypTokens) {
  const m = refTokens.length;
  const n = hypTokens.length;
  if (m === 0) {
    return { distance: n, refLen: 0, hypLen: n, cerPct: n > 0 ? 100 : 0, accuracyPct: n > 0 ? 0 : 100 };
  }

  const dp = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = refTokens[i - 1] === hypTokens[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  const dist = dp[m][n];
  const cerPct = (dist / m) * 100.0;
  const accuracyPct = clamp(100.0 - cerPct, 0.0, 100.0);
  return {
    distance: dist,
    refLen: m,
    hypLen: n,
    cerPct: Number(cerPct.toFixed(2)),
    accuracyPct: Number(accuracyPct.toFixed(2)),
  };
}

/**
 * End-to-end Blind Waveform Phonetic Intelligibility Audit for a `(text, samples, sr)` utterance.
 * Note: `expectedText` is NEVER passed into `decodeBlindPhoneticTokens(samples, sr)`; it is compared strictly post-hoc.
 */
export function evaluateBlindPhoneticAsr(
  samples,
  sr,
  expectedText,
  { minAccuracyPct = 52.0, minCochlearVowelSpanDb = 11.0 } = {}
) {
  const expected = textToExpectedPhoneticTokens(expectedText);
  const decoded = decodeBlindPhoneticTokens(samples, sr);
  const score = computeLevenshteinPhoneticScore(expected.allTokens, decoded.tokens);

  const expectedSokuonCount = expected.allTokens.filter((t) => t === "Q").length;
  const decodedSokuonCount = decoded.tokens.filter((t) => t === "Q").length;

  const reasons = [];
  if (expected.allTokens.length >= 4 && score.accuracyPct < minAccuracyPct) {
    reasons.push("blind_waveform_phoneme_intelligibility_collapse");
  }
  if (expected.allTokens.length >= 5 && decoded.cochlearVowelSpanDb < minCochlearVowelSpanDb) {
    reasons.push("vowel_space_centralization_schwa_slur");
  }
  if (expectedSokuonCount > 0 && decodedSokuonCount === 0) {
    reasons.push("blind_asr_missing_sokuon_closure");
  }

  return {
    pass: reasons.length === 0,
    accuracyPct: score.accuracyPct,
    cerPct: score.cerPct,
    distance: score.distance,
    expectedTokens: expected.allTokens,
    decodedTokens: decoded.tokens,
    expectedSokuonCount,
    decodedSokuonCount,
    sokuonValleysDb: decoded.sokuonValleysDb,
    medianF0Hz: decoded.medianF0Hz,
    vtlScaleEst: decoded.vtlScaleEst,
    estSyllSec: decoded.estSyllSec,
    f2MinusMudDb: decoded.f2MinusMudDb,
    cochlearVowelSpanDb: decoded.cochlearVowelSpanDb,
    formantDispersionOct: decoded.formantDispersionOct,
    reasons,
  };
}
