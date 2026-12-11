#!/usr/bin/env node
/**
 * native_hnr.mjs — zero-dependency pure-JS meters used by analyze.py
 *
 *   node native_hnr.mjs <mono16.wav>
 *
 * Prints JSON:
 *   hnr_native_db          : voiced pitch-synchronous autocorrelation HNR (median, dB),
 *                            measured after normalising each window to -18 dBFS (25 ms RMS p95)
 *   inspect_ripples_per_ms : TTS-LABO --inspect micro axis "ripples" (median over windows)
 *   inspect_curv           : TTS-LABO --inspect micro axis "curvRatio" (median over windows)
 *
 * Recordings longer than 10 s are split into 5 s windows and the median is reported.
 * The --inspect axes are loaded from this repository (../../src/filter1d.mjs, resolved
 * relative to this file). If that import fails they are reported as null.
 */
import fs from 'node:fs';

function readWav16(p) {
  const b = fs.readFileSync(p);
  let o = 12, sr = 0, ch = 1, bits = 16, data = null;
  while (o + 8 <= b.length) {
    const id = b.toString('ascii', o, o + 4), sz = b.readUInt32LE(o + 4);
    if (id === 'fmt ') { ch = b.readUInt16LE(o + 10); sr = b.readUInt32LE(o + 12); bits = b.readUInt16LE(o + 22); }
    if (id === 'data') { data = b.subarray(o + 8, Math.min(b.length, o + 8 + sz)); break; }
    o += 8 + sz + (sz & 1);
  }
  if (!data || bits !== 16) throw new Error('expected 16-bit PCM WAV (analyze.py writes one)');
  const n = Math.floor(data.length / (2 * ch)), x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let c = 0; c < ch; c++) s += data.readInt16LE(2 * (i * ch + c));
    x[i] = s / ch / 32768;
  }
  return { x, sr };
}

/** Pitch-synchronous autocorrelation HNR (dB) across voiced windows (median). */
export function measureVoicedHnrDb(pcm, sampleRate = 48000) {
  const win = Math.round(0.030 * sampleRate);
  const hop = Math.round(0.012 * sampleRate);
  const tauMin = Math.max(2, Math.floor(sampleRate / 480.0));
  const tauMax = Math.ceil(sampleRate / 180.0);
  const stepTau = sampleRate >= 40000 ? 2 : 1;
  const stepI = sampleRate >= 40000 ? 4 : 2;
  const hnrs = [];
  for (let s = 0; s + win + tauMax < pcm.length; s += hop) {
    let e0 = 0.0;
    for (let i = 0; i < win; i += stepI) e0 += pcm[s + i] * pcm[s + i];
    if (Math.sqrt(e0 / (win / stepI)) < 0.032) continue;
    let bestTau = tauMin, bestC = -1.0;
    for (let tau = tauMin; tau <= tauMax; tau += stepTau) {
      let d = 0.0, nA = 0.0, nB = 0.0;
      for (let i = 0; i < win; i += stepI) { const a = pcm[s + i], b = pcm[s + i + tau]; d += a * b; nA += a * a; nB += b * b; }
      const c = d / Math.sqrt(Math.max(1e-12, nA * nB));
      if (c > bestC) { bestC = c; bestTau = tau; }
    }
    const corrAt = (tau) => {
      let d = 0.0, nA = 0.0, nB = 0.0;
      for (let i = 0; i < win; i += 2) { const a = pcm[s + i], b = pcm[s + i + tau]; d += a * b; nA += a * a; nB += b * b; }
      return d / Math.sqrt(Math.max(1e-12, nA * nB));
    };
    let fineTau = bestTau, fineC = -1.0;
    for (let tau = Math.max(tauMin + 1, bestTau - 2); tau <= Math.min(tauMax - 1, bestTau + 2); tau++) {
      const c = corrAt(tau);
      if (c > fineC) { fineC = c; fineTau = tau; }
    }
    const cM = corrAt(fineTau - 1), c0 = fineC, cP = corrAt(fineTau + 1);
    const denom = cM - 2.0 * c0 + cP;
    bestC = denom < -1e-9 ? Math.min(0.9995, c0 - 0.25 * (cM - cP) * (cM - cP) / denom) : c0;
    if (bestC > 0.55) hnrs.push(10.0 * Math.log10(bestC / Math.max(1e-5, 1.0 - bestC)));
  }
  if (hnrs.length === 0) return null;
  hnrs.sort((a, b) => a - b);
  return hnrs[hnrs.length >> 1];
}

function normTo18(x, sr) {
  const N = Math.round(0.025 * sr), r = [];
  for (let s = 0; s + N < x.length; s += N) { let e = 0; for (let i = 0; i < N; i++) e += x[s + i] * x[s + i]; r.push(Math.sqrt(e / N)); }
  r.sort((a, b) => a - b);
  const p95 = r[Math.floor(0.95 * r.length)] || 1e-9;
  const g = Math.pow(10, -18 / 20) / p95;
  return x.map((v) => v * g);
}
const median = (a) => { const v = a.filter((q) => q != null && Number.isFinite(q)).sort((p, q) => p - q); return v.length ? v[v.length >> 1] : null; };

async function main() {
  const file = process.argv[2];
  if (!file) { console.error('usage: node native_hnr.mjs <mono16.wav>'); process.exit(2); }
  const { x, sr } = readWav16(file);
  const W = 5 * sr;
  const wins = x.length > 10 * sr ? Array.from({ length: Math.floor(x.length / W) }, (_, k) => x.subarray(k * W, (k + 1) * W)) : [x];
  const hnr = median(wins.map((w) => measureVoicedHnrDb(normTo18(w, sr), sr)));
  let ripples = null, curv = null, inspectError = null;
  try {
    const { evaluate10Axes } = await import(new URL('../../src/filter1d.mjs', import.meta.url));
    const reps = wins.map((w) => { try { return evaluate10Axes(w, sr).microVal; } catch { return null; } });
    ripples = median(reps.map((m) => (m ? m.ripplesPerMs : null)));
    curv = median(reps.map((m) => (m ? m.curvRatio : null)));
  } catch (e) { inspectError = String(e && e.message || e); }
  console.log(JSON.stringify({ hnr_native_db: hnr, inspect_ripples_per_ms: ripples, inspect_curv: curv, n_windows: wins.length, inspect_error: inspectError }));
}
main();
