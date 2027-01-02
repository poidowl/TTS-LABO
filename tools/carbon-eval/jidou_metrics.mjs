/**
 * Kana CER / phoneme PER with utterance-level bootstrap 95% CI.
 * Numbers are computed from measured hypotheses; this module invents nothing.
 */

import { contentPhones, kanaToPhoneGuide, normalizeKana } from "./kana_phones.mjs";

export function levenshtein(refSeq, hypSeq) {
  const r = Array.isArray(refSeq) ? refSeq : [...refSeq];
  const h = Array.isArray(hypSeq) ? hypSeq : [...hypSeq];
  const n = r.length;
  const m = h.length;
  if (n === 0) {
    return { refLen: 0, hypLen: m, substitutions: 0, insertions: m, deletions: 0, edits: m };
  }
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1));
  for (let i = 0; i <= n; i++) dp[i][0] = { cost: i, s: 0, i: 0, d: i };
  for (let j = 0; j <= m; j++) dp[0][j] = { cost: j, s: 0, i: j, d: 0 };
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const eq = r[i - 1] === h[j - 1];
      const sub = dp[i - 1][j - 1];
      const del = dp[i - 1][j];
      const ins = dp[i][j - 1];
      const candSub = { cost: sub.cost + (eq ? 0 : 1), s: sub.s + (eq ? 0 : 1), i: sub.i, d: sub.d };
      const candDel = { cost: del.cost + 1, s: del.s, i: del.i, d: del.d + 1 };
      const candIns = { cost: ins.cost + 1, s: ins.s, i: ins.i + 1, d: ins.d };
      let best = candSub;
      if (candDel.cost < best.cost) best = candDel;
      if (candIns.cost < best.cost) best = candIns;
      dp[i][j] = best;
    }
  }
  const end = dp[n][m];
  return {
    refLen: n,
    hypLen: m,
    substitutions: end.s,
    insertions: end.i,
    deletions: end.d,
    edits: end.cost,
  };
}

export function scoreUtterance(refKana, hypKana, hypPhones) {
  const kana = levenshtein(normalizeKana(refKana), normalizeKana(hypKana));
  const refPhones = contentPhones(kanaToPhoneGuide(refKana));
  const hypContent = contentPhones(hypPhones);
  const phones = levenshtein(refPhones, hypContent);
  return {
    kana,
    phones,
    kanaCerPct: kana.refLen === 0 ? (kana.edits === 0 ? 0 : 100) : (100 * kana.edits) / kana.refLen,
    phonePerPct: phones.refLen === 0 ? (phones.edits === 0 ? 0 : 100) : (100 * phones.edits) / phones.refLen,
  };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round((p / 100) * (sorted.length - 1))));
  return sorted[idx];
}

export function microRate(records, kind) {
  let edits = 0;
  let refLen = 0;
  for (const rec of records) {
    const block = kind === "kana" ? rec.kanaCer : rec.phoneErr;
    edits += block.edits;
    refLen += block.refLen;
  }
  return {
    nUtterances: records.length,
    nRef: refLen,
    edits,
    pct: refLen === 0 ? 0 : (100 * edits) / refLen,
  };
}

export function bootstrapCi(records, kind, { nBoot = 2000, seed = 20270102 } = {}) {
  const point = microRate(records, kind);
  if (records.length === 0) {
    return { ...point, ci95: [null, null], nBoot };
  }
  const rng = mulberry32(seed);
  const samples = new Array(nBoot);
  for (let b = 0; b < nBoot; b++) {
    const draw = [];
    for (let i = 0; i < records.length; i++) {
      draw.push(records[Math.floor(rng() * records.length)]);
    }
    samples[b] = microRate(draw, kind).pct;
  }
  samples.sort((a, b) => a - b);
  return {
    ...point,
    pct: Number(point.pct.toFixed(2)),
    ci95: [Number(percentile(samples, 2.5).toFixed(2)), Number(percentile(samples, 97.5).toFixed(2))],
    nBoot,
  };
}

export function pairedBootstrapDelta(baseRecords, candRecords, kind, { nBoot = 2000, seed = 20270104 } = {}) {
  if (baseRecords.length !== candRecords.length) {
    throw new Error(`paired bootstrap length mismatch: ${baseRecords.length} vs ${candRecords.length}`);
  }
  const n = baseRecords.length;
  const point = microRate(candRecords, kind).pct - microRate(baseRecords, kind).pct;
  let wins = 0;
  let ties = 0;
  let losses = 0;
  for (let i = 0; i < n; i++) {
    const b = kind === "kana" ? baseRecords[i].kanaCerPct : baseRecords[i].phonePerPct;
    const c = kind === "kana" ? candRecords[i].kanaCerPct : candRecords[i].phonePerPct;
    if (c < b) wins++;
    else if (c > b) losses++;
    else ties++;
  }
  if (n === 0) {
    return { n: 0, deltaPct: 0, ci95: [null, null], nBoot, wins, ties, losses };
  }
  const rng = mulberry32(seed);
  const samples = new Array(nBoot);
  for (let b = 0; b < nBoot; b++) {
    const baseDraw = [];
    const candDraw = [];
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(rng() * n);
      baseDraw.push(baseRecords[idx]);
      candDraw.push(candRecords[idx]);
    }
    samples[b] = microRate(candDraw, kind).pct - microRate(baseDraw, kind).pct;
  }
  samples.sort((a, b) => a - b);
  return {
    n,
    deltaPct: Number(point.toFixed(2)),
    ci95: [Number(percentile(samples, 2.5).toFixed(2)), Number(percentile(samples, 97.5).toFixed(2))],
    nBoot,
    wins,
    ties,
    losses,
  };
}

export function scoredRecordsFromSplit(split) {
  return split.utterances.map((u) => {
    const s = scoreUtterance(u.refKana, u.hypKana, u.hypPhones);
    return {
      ...u,
      kana: u.refKana,
      kanaCer: s.kana,
      phoneErr: s.phones,
      kanaCerPct: s.kanaCerPct,
      phonePerPct: s.phonePerPct,
    };
  });
}

export function summarizeBySpeaker(split, { nBoot = 2000, seed = 20270102 } = {}) {
  const groups = new Map();
  for (const rec of scoredRecordsFromSplit(split)) {
    if (!groups.has(rec.speaker)) groups.set(rec.speaker, []);
    groups.get(rec.speaker).push(rec);
  }
  const out = {};
  for (const [speaker, records] of groups) {
    out[speaker] = {
      n: records.length,
      kanaCer: bootstrapCi(records, "kana", { nBoot, seed }),
      phonePer: bootstrapCi(records, "phones", { nBoot, seed: seed + 1 }),
    };
  }
  return out;
}

export function summarizeSplit(utterances, { nBoot = 2000, seed = 20270102 } = {}) {
  const scored = utterances.map((u) => {
    const s = scoreUtterance(u.kana, u.hypKana, u.hypPhones);
    return {
      ...u,
      kanaCer: s.kana,
      phoneErr: s.phones,
      kanaCerPct: s.kanaCerPct,
      phonePerPct: s.phonePerPct,
    };
  });
  const maeVals = scored.map((u) => u.closedLoopErbMaeDb).filter((x) => Number.isFinite(x) && x > 0);
  const maeMean = maeVals.length ? maeVals.reduce((a, b) => a + b, 0) / maeVals.length : null;
  return {
    n: scored.length,
    kanaCer: bootstrapCi(scored, "kana", { nBoot, seed }),
    phonePer: bootstrapCi(scored, "phones", { nBoot, seed: seed + 1 }),
    meanClosedLoopErbMaeDb: maeMean === null ? null : Number(maeMean.toFixed(3)),
    utterances: scored.map((u) => ({
      id: u.id,
      speaker: u.speaker,
      refKana: u.kana,
      hypKana: u.hypKana,
      hypPhones: u.hypPhones,
      kanaCerPct: Number(u.kanaCerPct.toFixed(2)),
      phonePerPct: Number(u.phonePerPct.toFixed(2)),
      closedLoopErbMaeDb: u.closedLoopErbMaeDb,
    })),
  };
}
