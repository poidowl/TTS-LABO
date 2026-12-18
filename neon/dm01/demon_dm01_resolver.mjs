/**
 * neon/dm01/demon_dm01_resolver.mjs
 *
 * Direct Japanese Kana/Text -> DM01 (16 B / 10 ms demon-locked format) -> 48 kHz PCM.
 *
 * Because `DM01` hard-wires `demon`'s entire physical vocal instrument (glottal pulse,
 * pitch-synchronous Wagyu aspiration, H2 sweet bell, 1.12 kHz anti-honk, 2.74 kHz fairy bell,
 * 5.35 kHz silk halo, 7.25 kHz piriform canyon, 9-12 kHz airy revival), this resolver
 * ONLY emits compact 16-byte articulatory gestures!
 *
 * Zero neural weights. Zero recorded audio. Zero external dependencies.
 */

import { compileKoeScript } from "../../concepts/koe-script/src/koe_script.mjs";
import {
  DM01_SR,
  DM01_HOP,
  buildDm01Bytes,
  decodeDm01,
  clampDemonF0,
} from "./dm01_codec.mjs";

export const DEMON_DM01_DEFAULTS = Object.freeze({
  pitch: 286.0,
  mora: 136,
  contrast: 1.15,
  declination: 0.85,
  smile: 0.5,
  seed: 20260419,
});

const VOWEL_FORMANTS = Object.freeze({
  a:        [1020, 1755, 2860],
  i:        [ 330, 3120, 3720],
  u:        [ 380, 2450, 2960],
  e:        [ 570, 2760, 3380],
  o:        [ 520, 1320, 2790],
  N:        [ 310, 1480, 2850],
  w:        [ 350, 1020, 2800],
  y:        [ 330, 3050, 3680],
  voicebar: [ 270, 1280, 2780],
});

const CONS_LOCI = Object.freeze({
  p:  [280, 1050, 2950], b:  [280, 1050, 2950], m:  [290, 1150, 2980],
  t:  [300, 2320, 3350], d:  [300, 2320, 3350], n:  [300, 2280, 3320],
  r:  [320, 2180, 3220], s:  [310, 2380, 3380], z:  [310, 2380, 3380],
  sh: [310, 2860, 3580], j:  [310, 2860, 3580], ch: [310, 2860, 3580],
  k:  [310, 2150, 3120], g:  [310, 2150, 3120], h:  [460, 1980, 3320],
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
 * Compile Japanese kana/text into a compact `16 B / 10 ms` DM01 binary.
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

  // Normalize F0 and apply `demon` phrase prosody
  const voicedF0s = plan.filter((x) => x.f0 > 0).map((x) => x.f0).sort((a, b) => a - b);
  const medianF0 = voicedF0s.length ? voicedF0s[voicedF0s.length >> 1] : p.pitch;
  for (const fr of plan) {
    if (fr.f0 > 0) fr.f0 = clampDemonF0(p.pitch * Math.pow(fr.f0 / medianF0, 0.84 * p.contrast));
  }

  const n = plan.length;
  const rows = new Array(n);

  // Track next-vowel F2 for consonant coarticulation
  const nextF2 = new Float64Array(n).fill(2100);
  const nextLip = new Float64Array(n).fill(0);
  let lF2 = 2100, lLip = 0;
  for (let i = n - 1; i >= 0; i--) {
    nextF2[i] = lF2;
    nextLip[i] = lLip;
    if (plan[i].f0 > 0 && !plan[i].vbar) {
      lF2 = plan[i].shape[1];
      const jO = clamp((plan[i].shape[0] - 320) / 680, 0, 1);
      const tF = clamp((lF2 - 1100) / 2050, 0, 1);
      lLip = (1 - jO) * (1 - tF);
    }
  }

  for (let a = 0, b; a < n; a = b) {
    if (plan[a].k.kind === "silence") {
      rows[a] = { f0: 0, gainDb: -96, consGainDb: -96 };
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
        rows[j] = { f0: 0, gainDb: -96, consGainDb: -96, f1: fr.shape[0], f2: nextF2[j], f3: fr.shape[2], lipR: nextLip[j] };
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

      // Coarticulated formants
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

      const jawOpen = clamp((f1 - 320) / 680, 0, 1);
      const tongueFront = clamp((f2 - 1100) / 2050, 0, 1);
      const lipR = (1 - jawOpen) * (1 - tongueFront);
      const tailSoft = remF < 12 ? clamp(1 - remF / 12, 0, 1) * (cKind === 2 ? 1.0 : 0.45) : 0;

      const releaseDb = -2.2 * Math.exp(-(j - a) / 0.8) - 18.0 * Math.exp(-remF / tailDecay);
      const phraseWaveDb = 2.2 * Math.exp(-pos / 0.42) - 2.4 * Math.pow(pos, 1.15);
      const gainDb = f0 > 0
        ? clamp(-16.0 + clamp(fr.k.gainDb, -14, 3) + releaseDb + phraseWaveDb - (fr.isTap ? 4.0 : 0) - (fr.vbar ? 5.0 : 0), -56, -4)
        : -96;

      // Consonant air gesture
      const isNoise = fr.k.kind === "fric" || fr.k.kind === "burst" || fr.k.kind === "aspir" || fr.k.kind === "breath_in";
      let consType = 0;
      let consGainDb = -96;
      let consFreq = 3600;
      if (isNoise) {
        const ak = (fr.k.airKey || "").toLowerCase();
        const isBurst = fr.k.kind === "burst";
        const env = 20 * Math.log10(0.38 + 0.62 * Math.sin(Math.PI * clamp(fr.u, 0.12, 0.88)));
        if (ak === "s" || ak === "ts") { consType = 3; consFreq = 6800; consGainDb = -29 + env; }
        else if (ak === "sh" || ak === "ch") { consType = 4; consFreq = 4400; consGainDb = -29.5 + env; }
        else if (ak.startsWith("k")) {
          consType = 1;
          consFreq = mix(clamp(nextF2[j] * 0.88, 1750, 2900), 950, clamp(nextLip[j] * 1.1, 0, 1));
          consGainDb = (isBurst ? -29.5 : -33.0) + env;
        }
        else if (ak === "t") { consType = 2; consFreq = 5000; consGainDb = (isBurst ? -29.5 : -33.0) + env; }
        else if (ak === "p" || ak === "f") { consType = 5; consFreq = 1800; consGainDb = -33.0 + env; }
        else { consType = 6; consFreq = clamp(nextF2[j] * 1.05, 1800, 3600); consGainDb = -33.5 + env; }
      }

      rows[j] = {
        f0,
        gainDb,
        f1, f2, f3,
        breath: clamp(0.40 + 0.32 * tailSoft + (fr.nasal ? 0.15 : 0), 0.25, 0.92),
        lipR,
        nasal: fr.nasal ? 0.85 : 0.0,
        consType,
        consGainDb,
        consFreq,
        smile: p.smile,
        flags: (f0 > 0 ? 1 : 0) | (fr.k.kind === "burst" ? 2 : 0) | (fr.isTap ? 4 : 0),
      };
    }
  }

  // Append 8 silent release rows (80 ms)
  for (let t = 0; t < 8; t++) rows.push({ f0: 0, gainDb: -96, consGainDb: -96 });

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
