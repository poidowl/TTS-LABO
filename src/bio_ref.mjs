/**
 * src/bio_ref.mjs — License-clean Zero-Dependency Bio-Acoustic Reference Voice Generator
 *
 * Synthesizes multi-mora Japanese text into continuous Klatt/Fant cascade-resonator
 * reference waveforms with physiologically coupled subglottal pressure, smooth formant
 * coarticulation, cushioned obstruents, living breath floor, and natural final-mora taper.
 * Used as an out-of-the-box clean PASS control shelf alongside user-dropped local WAVs.
 */

export function makeBioRng(seed = 2026) {
  let a = (seed ^ 0x6d2b79f5) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return -1.0 + 2.0 * (((t ^ (t >>> 14)) >>> 0) / 4294967296.0);
  };
}

const VOWEL_FORMANTS = {
  a: [820, 1340, 2950, 1.00],
  i: [340, 2380, 3220, 0.74],
  u: [370, 1380, 2780, 0.76],
  e: [520, 1980, 2920, 0.88],
  o: [500, 960, 2820, 0.90],
  N: [300, 1080, 2550, 0.72],
};

function parseKanaMorae(text) {
  const s = String(text || "こんにちは").trim();
  const events = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const next = s[i + 1] || "";
    if ("、，,".includes(ch)) {
      events.push({ type: "pause", durSec: 0.19 });
      continue;
    }
    if ("。．.!！?？".includes(ch)) {
      continue;
    }
    if ("ゃゅょャュョ".includes(ch)) continue;
    if (ch === "っ" || ch === "ッ") {
      events.push({ type: "seal", durSec: 0.075 });
      continue;
    }
    let v = "a";
    let cons = "none";
    if ("んン".includes(ch)) {
      v = "N";
      cons = "nasal";
    } else {
      const code = ch.charCodeAt(0);
      if ("いきしちにひみりぎじぢびぴイキシチニヒミリギジヂビピ".includes(ch)) v = "i";
      else if ("うくすつぬふむゆんるぐずづぶぷウクスツヌフムユルグズヅブプ".includes(ch)) v = "u";
      else if ("えけせてねへめれげぜでべぺエケセテネヘメレゲゼデベペ".includes(ch)) v = "e";
      else if ("おこそとのほもよろをごぞどぼぽオコソトノホモヨロヲゴゾドボポ".includes(ch)) v = "o";
      if ("ゃャ".includes(next)) v = "a";
      else if ("ゅュ".includes(next)) v = "u";
      else if ("ょョ".includes(next)) v = "o";

      if ("さしすせそざじずぜぞサシスセソ".includes(ch)) cons = "fric";
      else if ("かきくけこたちつてとぱぴぷぺぽカキクケコタチツテトパピプペポ".includes(ch)) cons = "stop";
      else if ("なにぬねのまみむめもナニヌネノマミムメモ".includes(ch)) cons = "nasal";
      else if (code < 12352) continue;
    }
    events.push({ type: "mora", vowel: v, cons, durSec: v === "N" ? 0.125 : 0.138 });
  }
  if (!events.some((e) => e.type === "mora")) {
    events.push(
      { type: "mora", vowel: "o", cons: "stop", durSec: 0.14 },
      { type: "mora", vowel: "a", cons: "none", durSec: 0.15 },
      { type: "mora", vowel: "i", cons: "fric", durSec: 0.14 },
      { type: "mora", vowel: "o", cons: "none", durSec: 0.16 }
    );
  }
  return events;
}

export function synthBioReference(text, opts = {}) {
  const preset = opts.preset ?? "female_ideal";
  const sr = opts.sr ?? 48000;
  const rng = makeBioRng(opts.seed ?? 2026);
  const events = parseKanaMorae(text);

  const isMaleTract = preset === "male_falsetto" || preset === "male_chest";
  const isFalsetto = preset === "male_falsetto";
  const tractDiv = isMaleTract ? 1.38 : 0.96;
  const baseF0 = preset === "male_chest" ? 124.0 : 286.0;

  // Split events into breath clauses around pauses
  const clauses = [[]];
  for (const ev of events) {
    if (ev.type === "pause") {
      clauses.push({ pauseSec: ev.durSec });
      clauses.push([]);
    } else {
      clauses[clauses.length - 1].push(ev);
    }
  }

  let totalSec = 0.05; // 25ms lead + tail silence
  const timeline = [];
  for (const item of clauses) {
    if (!Array.isArray(item)) {
      timeline.push({ kind: "pause", t0: totalSec, t1: totalSec + item.pauseSec });
      totalSec += item.pauseSec;
      continue;
    }
    if (!item.length) continue;
    const cStart = totalSec;
    let cEnd = cStart;
    for (let idx = 0; idx < item.length; idx++) {
      const ev = item[idx];
      const isLastInClause = idx === item.length - 1;
      const d = isLastInClause ? ev.durSec * 1.18 : ev.durSec;
      timeline.push({ ...ev, kind: ev.type, t0: cEnd, t1: cEnd + d, clauseIdx: idx, clauseLen: item.length });
      cEnd += d;
    }
    for (const seg of timeline) {
      if (seg.t0 >= cStart && seg.t1 <= cEnd && seg.kind === "mora") {
        seg.clauseStart = cStart;
        seg.clauseDur = Math.max(0.12, cEnd - cStart);
      }
    }
    totalSec = cEnd;
  }
  totalSec += 0.085;

  const N = Math.max(960, Math.round(totalSec * sr));
  const out = new Float32Array(N);

  // Time-varying Klatt cascade resonator state
  let y1a = 0, y1b = 0, y2a = 0, y2b = 0, y3a = 0, y3b = 0, ySa = 0, ySb = 0;
  const stepRes = (x, fHz, bwHz, s1, s2) => {
    const r = Math.exp((-Math.PI * bwHz) / sr);
    const w0 = (2 * Math.PI * fHz) / sr;
    const a1 = 2 * r * Math.cos(w0);
    const a2 = -r * r;
    const g = 1.0 - a1 - a2;
    const y = g * x + a1 * s1 + a2 * s2;
    return [y, s1];
  };

  let curF1 = 620 / tractDiv;
  let curF2 = 1520 / tractDiv;
  let curF3 = 2950 / tractDiv;
  let curVGain = 0.88;
  const alphaFormant = 1 - Math.exp(-1 / (0.058 * sr)); // 28ms tongue-body inertia

  let phase = 0;
  let glotLp = 0;
  let noiseLp = 0;
  let prevTract = 0;
  let segPtr = 0;

  for (let i = 0; i < N; i++) {
    const t = i / sr;
    while (segPtr + 1 < timeline.length && t >= timeline[segPtr].t1) segPtr++;
    const seg = timeline[segPtr];
    const wn = rng();
    noiseLp = 0.76 * noiseLp + 0.24 * wn;
    const hpNoise = wn - noiseLp;

    if (!seg || t < seg.t0 || t >= seg.t1) {
      // Gentle ambient room air (-58 dB)
      out[i] = 0.0009 * noiseLp;
      prevTract *= 0.96;
      continue;
    }

    if (seg.kind === "pause") {
      const u = (t - seg.t0) / Math.max(0.01, seg.t1 - seg.t0);
      // Living respiratory intake air (-42 dB palatal-velar breath)
      const [bs1, bs2] = stepRes(hpNoise, 1900 / tractDiv, 700, ySa, ySb);
      ySa = bs1; ySb = bs2;
      out[i] = 0.024 * Math.sin(Math.PI * u) * (0.4 * noiseLp + bs1);
      prevTract *= 0.95;
      continue;
    }

    if (seg.kind === "seal") {
      out[i] = 0.0008 * noiseLp;
      prevTract *= 0.92;
      continue;
    }

    // Mora segment
    const mDur = seg.t1 - seg.t0;
    const uMora = (t - seg.t0) / mDur;
    const uClause = (t - seg.clauseStart) / seg.clauseDur;

    // Smooth formant target tracking
    const vf = VOWEL_FORMANTS[seg.vowel] || VOWEL_FORMANTS.a;
    const tgtF1 = (seg.cons === "nasal" && uMora < 0.34 ? 300 : vf[0]) / tractDiv;
    const tgtF2 = vf[1] / tractDiv;
    const tgtF3 = vf[2] / tractDiv;
    curF1 += alphaFormant * (tgtF1 - curF1);
    curF2 += alphaFormant * (tgtF2 - curF2);
    curF3 += alphaFormant * (tgtF3 - curF3);
    curVGain += alphaFormant * (vf[3] - curVGain);

    // Subglottal lung pressure envelope with natural pitch-accent arch, viscoelastic hysteresis, and smooth final release
    const accentArch = Math.sin(Math.PI * Math.min(1, uClause * 1.12)) * 0.34;
    const declination = 1.0 - 0.34 * uClause;
    const isFinalMora = seg.clauseIdx === seg.clauseLen - 1;
    let moraEnv = 1.0;
    if (seg.clauseIdx === 0 && t - seg.t0 < 0.036) {
      const ua = (t - seg.t0) / 0.036;
      moraEnv *= 0.5 - 0.5 * Math.cos(Math.PI * ua);
    }
    if (isFinalMora) {
      const rem = seg.t1 - t;
      const relSec = Math.min(0.068, mDur * 0.52);
      if (rem < relSec) {
        moraEnv *= 0.5 - 0.5 * Math.cos((Math.PI * Math.max(0, rem)) / relSec);
      }
    } else {
      moraEnv *= 0.84 + 0.16 * Math.sin(Math.PI * uMora);
    }

    // Consonantal phase inside mora
    let cMode = "voiced";
    let obstrGain = 0;
    let voiceGate = 1.0;
    if (seg.cons === "stop") {
      if (uMora < 0.24) {
        cMode = "closure";
        voiceGate = 0;
      } else if (uMora < 0.36) {
        cMode = "burst";
        const ub = (uMora - 0.24) / 0.12;
        obstrGain = 0.085 * Math.exp(-ub * 2.6); // Cushioned burst (-14 dB below vowel!)
        voiceGate = ub * ub;
      } else if (uMora < 0.48) {
        voiceGate = 0.5 - 0.5 * Math.cos((Math.PI * (uMora - 0.36)) / 0.12);
      }
    } else if (seg.cons === "fric") {
      if (uMora < 0.36) {
        const uf = uMora / 0.36;
        obstrGain = 0.068 * Math.sin(Math.PI * uf);
        voiceGate = uf > 0.72 ? (uf - 0.72) / 0.28 : 0;
      } else if (uMora < 0.46) {
        voiceGate = 0.5 - 0.5 * Math.cos((Math.PI * (uMora - 0.36)) / 0.10);
      }
    }

    const subglottal = Math.max(0, (0.68 * declination + accentArch) * moraEnv);
    // Pitch coupled directly to subglottal pressure + natural micro-tremor (with 18ms phase lead for hysteresis!)
    const f0Lead = Math.sin(Math.PI * Math.min(1, Math.max(0, (uClause + 0.03) * 1.12)));
    const f0 =
      baseF0 *
      (0.92 + 0.21 * f0Lead - 0.11 * uClause + 0.035 * Math.sin(2 * Math.PI * 5.1 * t) + 0.004 * noiseLp);

    phase += f0 / sr;
    if (phase >= 1.0) phase -= 1.0;

    let sample = 0;
    if (obstrGain > 1e-5) {
      const [bs1, bs2] = stepRes(hpNoise, 3750 / tractDiv, 780, ySa, ySb);
      ySa = bs1; ySb = bs2;
      sample += obstrGain * declination * (0.35 * hpNoise + 1.45 * bs1);
    }

    if (cMode !== "closure" && voiceGate > 1e-4 && subglottal > 1e-4) {
      let gFlow = 0;
      if (isFalsetto) {
        gFlow = 0.65 * Math.sin(2 * Math.PI * phase) + 0.22 * Math.sin(4 * Math.PI * phase) + 0.055 * wn;
        glotLp = 0.44 * glotLp + 0.56 * gFlow;
      } else {
        // LF-style asymmetric glottal flow: slow opening (u^2.2), abrupt elastic closure snap (1 - u^12)
        const oq = 0.55 - 0.06 * Math.min(1, subglottal);
        if (phase < oq) {
          const u = phase / oq;
          gFlow = Math.pow(u, 2.3) * (1.0 - Math.pow(u, 13.0)) * 2.65;
        }
        glotLp = 0.14 * glotLp + 0.86 * (gFlow + 0.010 * noiseLp);
      }
      const bwScale = seg.cons === "nasal" && uMora < 0.42 ? 1.45 : 1.0;
      const [r1y, r1s] = stepRes(glotLp, curF1, 90 * bwScale, y1a, y1b);
      y1a = r1y; y1b = r1s;
      const [r2y, r2s] = stepRes(r1y, curF2, 120 * bwScale, y2a, y2b);
      y2a = r2y; y2b = r2s;
      const [r3y, r3s] = stepRes(r2y, curF3, 175 * bwScale, y3a, y3b);
      y3a = r3y; y3b = r3s;

      const rad = (r3y - prevTract) * 9.2;
      prevTract = r3y;
      sample += rad * subglottal * voiceGate * curVGain;
    } else {
      prevTract *= 0.92;
    }

    out[i] = sample;
  }

  let pk = 1e-6;
  for (let i = 0; i < N; i++) if (Math.abs(out[i]) > pk) pk = Math.abs(out[i]);
  const scale = 0.82 / pk;
  for (let i = 0; i < N; i++) out[i] *= scale;
  return { samples: out, sr, sampleRate: sr };
}
