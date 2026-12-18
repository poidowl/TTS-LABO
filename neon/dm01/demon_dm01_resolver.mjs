/**
 * neon/dm01/demon_dm01_resolver.mjs
 *
 * Direct Japanese Kana/Text -> Studio DM01 (96 B / 10 ms, 48-band demon-locked format) -> 48 kHz PCM.
 *
 * Emits full 48-band (120..16,000 Hz) vocal-tract envelopes anchored to `DEMON_BASE_48`
 * plus 16-band studio aperiodicity, decoded by `neon/dm01/dm01_codec.mjs`.
 *
 * Zero neural weights. Zero recorded audio. Zero external dependencies.
 */

import { compileKoeScript } from "../../concepts/koe-script/src/koe_script.mjs";
import {
  DM01_SR,
  DM01_HOP,
  DM01_ENV_BANDS,
  DM01_AP_BANDS,
  DM01_CENTERS_48,
  DEMON_BASE_48,
  DEMON_LO_48,
  DEMON_HI_48,
  buildDm01Bytes,
  decodeDm01,
  clampDemonF0,
} from "./dm01_codec.mjs";

export const DEMON_DM01_DEFAULTS = Object.freeze({
  pitch: 286.0,
  mora: 136,
  contrast: 1.15,
  declination: 0.85,
  seed: 20260419,
});

const VOWEL_FORMANTS = Object.freeze({
  a:        [ 960, 1720, 2820],
  i:        [ 320, 2920, 3550],
  u:        [ 360, 2320, 2900],
  e:        [ 540, 2640, 3280],
  o:        [ 500, 1280, 2750],
  N:        [ 310, 1450, 2820],
  w:        [ 340, 1040, 2760],
  y:        [ 320, 2880, 3520],
  voicebar: [ 270, 1260, 2750],
});

const CONS_LOCI = Object.freeze({
  p:  [280, 1050, 2900], b:  [280, 1050, 2900], m:  [290, 1150, 2920],
  t:  [300, 2280, 3300], d:  [300, 2280, 3300], n:  [300, 2240, 3260],
  r:  [320, 2150, 3180], s:  [310, 2340, 3320], z:  [310, 2340, 3320],
  sh: [310, 2780, 3500], j:  [310, 2780, 3500], ch: [310, 2780, 3500],
  k:  [310, 2120, 3080], g:  [310, 2120, 3080], h:  [460, 1960, 3260],
  f:  [300, 1180, 2950],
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
 * Build a 48-band vocal-tract envelope anchored directly on `DEMON_BASE_48`
 * and modulated cleanly by vowel formants, lip rounding, nasality, or consonant air.
 */
function buildEnv48(f1, f2, f3, lipR, nasal, vbar, isTap, isNoise, consFreq, consWidth) {
  const env = new Float32Array(DM01_ENV_BANDS);
  for (let b = 0; b < DM01_ENV_BANDS; b++) {
    const fc = DM01_CENTERS_48[b];
    let db = DEMON_BASE_48[b];
    if (isNoise) {
      const shape = -12.0 * Math.pow((fc - consFreq) / (consWidth + 900), 2);
      const lowCut = fc < 900 ? -24.0 * clamp((900 - fc) / 600, 0, 1) : 0;
      db = DEMON_HI_48[b] - 6.0 + shape + lowCut;
    } else {
      // Modulate around `DEMON_BASE_48` with smooth vowel poles & lip-rounding carve
      const p1 = 9.0 * bell(fc, f1, 85 + 0.08 * f1);
      const p2 = 12.5 * bell(fc, f2, 130 + 0.08 * f2);
      const p3 = 8.0 * bell(fc, f3, 190 + 0.08 * f3);
      const roundCut = -20.0 * Math.pow(lipR, 0.8) * clamp((fc - 1650) / 1400, 0, 1);
      const nCut = nasal ? (-10.0 * bell(fc, 1300, 360) - 14.0 * clamp((fc - 1500) / 1400, 0, 1)) : 0;
      const vbCut = vbar ? -14.0 * clamp((fc - 900) / 1200, 0, 1) : 0;
      const tapCut = isTap ? -12.0 * clamp((fc - 700) / 1000, 0, 1) : 0;
      db = db - 2.5 + p1 + p2 + p3 + roundCut + nCut + vbCut + tapCut;
    }
    env[b] = clamp(db, DEMON_LO_48[b], DEMON_HI_48[b]);
  }
  return env;
}

/**
 * Compile Japanese kana/text into a studio-grade `96 B / 10 ms` DM01 binary.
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
  const plan = [];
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

    const isIntervocalicVbar = vbar && prevK && prevK.kind === "vowel";
    const isHighAfterVoiceless =
      k.kind === "vowel" && (k.vowelStart === "u" || k.vowelStart === "i") &&
      prevK && (prevK.kind === "burst" || prevK.kind === "fric") && (prevK.voicing ?? 0) < 0.25 && k.dtMs >= 55;
    const isAfterTap =
      k.kind === "vowel" && (k.vowelStart === "u" || k.vowelStart === "i") &&
      prevK && (prevK.kind === "tap" || (prevK.sourceLabel || "").includes(":tap")) && k.dtMs >= 55;

    let posRate = 1.0;
    if (k.kind === "vowel" && mTot >= 3 && mIdx >= 0) {
      const isFinal = mIdx === mTot - 1;
      if (mIdx === 0) posRate = 1.06;
      else if (isFinal && cKind === 2) posRate = 1.32;
      else if (isFinal && cKind === 3) posRate = 1.24;
      else if (isFinal && cKind === 1) posRate = 1.18;
      else if (mIdx > 0 && mIdx < mTot - 1 && FAST_PARTICLES.has(ch0)) posRate = 0.84;
      else posRate = 0.94;
    }

    const baseDt =
      k.kind === "closure" ? Math.max(66, Math.round(k.dtMs * 1.9))
      : k.kind === "burst" && (k.voicing ?? 0) < 0.25 ? Math.max(18, Math.round(k.dtMs * 1.4))
      : isIntervocalicVbar ? Math.min(16, k.dtMs)
      : isHighAfterVoiceless ? Math.max(32, Math.round(k.dtMs * 0.54))
      : isAfterTap ? Math.max(40, Math.round(k.dtMs * 0.68))
      : k.dtMs;
    const effDtMs = k.kind === "vowel" ? Math.max(32, Math.round(baseDt * posRate)) : baseDt;
    endMs += effDtMs;

    const fStart = getFormants(k.vowelStart);
    const fEnd = getFormants(k.vowelEnd);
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
      return {
        k, u, mIdx, mTot, cKind, pIdx,
        shape, locus, nasal, vbar, isTap,
        f0: k.voicing > 0.1 && rawF0 > 50 ? rawF0 : 0,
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

  const voicedF0s = plan.filter((x) => x.f0 > 0).map((x) => x.f0).sort((a, b) => a - b);
  const medianF0 = voicedF0s.length ? voicedF0s[voicedF0s.length >> 1] : p.pitch;
  for (const fr of plan) {
    if (fr.f0 > 0) fr.f0 = clampDemonF0(p.pitch * Math.pow(fr.f0 / medianF0, 0.84 * p.contrast));
  }

  const n = plan.length;
  const rows = new Array(n);

  const nextF2 = new Float64Array(n).fill(2050);
  const nextLip = new Float64Array(n).fill(0);
  let lF2 = 2050, lLip = 0;
  for (let i = n - 1; i >= 0; i--) {
    nextF2[i] = lF2;
    nextLip[i] = lLip;
    if (plan[i].f0 > 0 && !plan[i].vbar) {
      lF2 = plan[i].shape[1];
      const jO = clamp((plan[i].shape[0] - 300) / 650, 0, 1);
      const tF = clamp((lF2 - 1050) / 1900, 0, 1);
      lLip = (1 - jO) * (1 - tF);
    }
  }

  for (let a = 0, b; a < n; a = b) {
    if (plan[a].k.kind === "silence") {
      rows[a] = { f0: 0, rmsDb: -96 };
      b = a + 1;
      continue;
    }
    b = a + 1;
    while (b < n && plan[b].k.kind !== "silence") b++;
    const lenF = b - a;
    const lenS = lenF / 100;
    const cKind = plan[a].cKind;
    const pIdx = plan[a].pIdx;
    const entryBoost = pIdx === 0 || (pIdx > 0 && a > 1 && plan[a - 1].cKind >= 2) ? 3.8 : 2.6;
    const tailDecay = cKind === 2 ? 5.2 : cKind === 1 ? 2.8 : 3.4;

    for (let j = a; j < b; j++) {
      const fr = plan[j];
      const tSec = (j - a) / 100;
      const remF = b - 1 - j;
      const pos = lenF > 1 ? (j - a) / (lenF - 1) : 0;

      if (fr.k.kind === "closure") {
        rows[j] = { f0: 0, rmsDb: -96 };
        continue;
      }

      let f0 = fr.f0;
      if (f0 > 0) {
        const declSt = -p.declination * clamp(tSec - 0.14 * lenS, -0.4, 1.2);
        const mPos = fr.mIdx >= 0 ? fr.mIdx + fr.u : 0;
        const prog = clamp(mPos / Math.max(1.5, fr.mTot - 0.5), 0, 1);
        const remM = Math.max(0, fr.mTot - mPos);
        let apSt = fr.mTot >= 3
          ? entryBoost * Math.exp(-mPos / 1.05) - 1.8 * prog
          : 2.0 * (1 - pos) - 0.4 * pos;
        if (remM < 1.15) {
          const uTail = Math.pow(1 - remM / 1.15, 1.35);
          if (cKind === 3) apSt += 4.4 * uTail;
          else if (cKind === 1) apSt += 2.0 * uTail;
          else if (cKind === 2) apSt -= 1.2 * uTail;
          else apSt += 1.4 * uTail;
        }
        f0 = clampDemonF0(f0 * Math.pow(2, (declSt + 0.94 * apSt) / 12));
      }

      let [f1, f2, f3] = fr.shape;
      if (f0 > 0 && !fr.nasal && !fr.vbar && !fr.isTap) {
        const prevC = j > a && (plan[j - 1].f0 === 0 || plan[j - 1].nasal || plan[j - 1].isTap) ? plan[j - 1] : null;
        if (prevC && prevC.locus) {
          const w = 0.48 * Math.exp(-fr.u * 4.0);
          f1 = mix(f1, prevC.locus[0], w);
          f2 = mix(f2, prevC.locus[1], w);
          f3 = mix(f3, prevC.locus[2], w * 0.7);
        }
        if (fr.u > 0.62) {
          const wN = 0.28 * Math.pow((fr.u - 0.62) / 0.38, 1.4);
          f2 = mix(f2, nextF2[j], wN);
        }
      }

      const jawOpen = clamp((f1 - 300) / 650, 0, 1);
      const tongueFront = clamp((f2 - 1050) / 1900, 0, 1);
      const lipR = (1 - jawOpen) * (1 - tongueFront);
      const tailSoft = remF < 12 ? clamp(1 - remF / 12, 0, 1) * (cKind === 2 ? 1.0 : 0.45) : 0;

      const isNoise = fr.k.kind === "fric" || fr.k.kind === "burst" || fr.k.kind === "aspir" || fr.k.kind === "breath_in";
      let consFreq = 3600, consWidth = 1800, noiseDb = -96;
      if (isNoise) {
        const ak = (fr.k.airKey || "").toLowerCase();
        const env = 20 * Math.log10(0.38 + 0.62 * Math.sin(Math.PI * clamp(fr.u, 0.12, 0.88)));
        if (ak === "s" || ak === "ts") { consFreq = 6800; consWidth = 1800; noiseDb = -36 + env; }
        else if (ak === "sh" || ak === "ch") { consFreq = 4400; consWidth = 1700; noiseDb = -37 + env; }
        else if (ak.startsWith("k")) {
          consFreq = mix(clamp(nextF2[j] * 0.88, 1750, 2900), 1000, clamp(nextLip[j] * 1.1, 0, 1));
          consWidth = 1800;
          noiseDb = -39 + env;
        }
        else if (ak === "t") { consFreq = 5000; consWidth = 2000; noiseDb = -38 + env; }
        else { consFreq = clamp(nextF2[j] * 1.05, 1800, 3600); consWidth = 1900; noiseDb = -41 + env; }
      }

      const releaseDb = -2.2 * Math.exp(-(j - a) / 0.8) - 18.0 * Math.exp(-remF / tailDecay);
      const phraseWaveDb = 2.2 * Math.exp(-pos / 0.42) - 2.4 * Math.pow(pos, 1.15);
      const rmsDb = f0 > 0
        ? clamp(-28.0 + clamp(fr.k.gainDb, -14, 3) + releaseDb + phraseWaveDb - (fr.isTap ? 4.0 : 0) - (fr.vbar ? 5.0 : 0), -68, -12)
        : (isNoise ? clamp(noiseDb, -68, -22) : -96);

      const envRelDb = buildEnv48(f1, f2, f3, lipR, fr.nasal, fr.vbar, fr.isTap, isNoise && f0 === 0, consFreq, consWidth);
      const ap16 = new Float32Array(DM01_AP_BANDS);
      for (let bi = 0; bi < DM01_AP_BANDS; bi++) {
        if (f0 === 0) {
          ap16[bi] = 1.0;
        } else {
          const fc = 120 * Math.pow(16000 / 120, bi / (DM01_AP_BANDS - 1));
          ap16[bi] = fc < 2400 ? 0.015 + 0.03 * tailSoft
            : fc < 5600 ? 0.06 + 0.14 * ((fc - 2400) / 3200) + 0.12 * tailSoft
            : 0.55 + 0.40 * clamp((fc - 5600) / 6000, 0, 1);
        }
      }

      rows[j] = {
        f0,
        rmsDb,
        hnr: f0 > 0 ? 0.96 - 0.15 * tailSoft : 0,
        envRelDb,
        ap16,
        flags: f0 > 0 ? 1 : (isNoise ? 2 : 0),
      };
    }
  }

  for (let t = 0; t < 8; t++) rows.push({ f0: 0, rmsDb: -96 });

  const dm01 = buildDm01Bytes(rows, DM01_SR, DM01_HOP);
  return {
    dm01,
    rows: rows.length,
    durationSec: (rows.length * DM01_HOP) / DM01_SR,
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
