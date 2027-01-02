/**
 * audit_koe3.mjs — Neon研究員 KOE3 独立検証・破壊テストスイート
 *
 * 役割:
 *   Carbon が直す。Neon が壊しにいく。Astra が司会に料理する。
 *
 * 検証項目:
 *   1. 現行版 (3ec2605) vs ゲイン制限解除バリエーション（Astra発見の2箇所 + 周期下限の計4系統）
 *      - 64帯域ERBスペクトル MAE <= 2.0 dB（Carbon §6 反証基準）
 *      - quiet_env_d < 0.2（無音/低音圧フレームの包絡誤差）
 *      - active_env_d（有声/発話部のフレーム包絡誤差）
 *      - F0 中央値誤差・時間軸ラグ (ms)・全体 RMS 誤差 (dB)
 *   2. 実データ（KOE-P-01 の満別花丸 12文 69/72、ローカル指定時）での独立追試
 *   3. 修正が通用しない反例テスト 6 系統（高音・低音・囁き・破裂音・長母音・語尾）
 *   4. 別評価尺度による「数値だけ改善して声を壊していないか」監査
 *      (Mimi 01 / Cross-Band Link / AirCaress / Vowel Sobriety / Yata / MIRROR_31_CORE / Clipping)
 *
 * 使い方:
 *   node audit_koe3.mjs /path/to/koe3_persona.mjs [/path/to/KOE-P-01] [/path/to/out.json]
 */

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { renderKoeToWav, fftRadix2 } from "/home/antigravity/poidowl/TTS-LABO/concepts/koe/src/koe_codec.mjs";
import { evaluateUnifiedGate } from "/home/antigravity/poidowl/TTS-LABO/src/unified_gate.mjs";
import { measureCrossBandLink1D, measureAirCaress1D } from "/home/antigravity/poidowl/TTS-LABO/src/index.mjs";

const KOE3_PATH = process.argv[2];
const DATA_DIR = process.argv[3] || "";
const OUT_JSON = process.argv[4] || "";

if (!KOE3_PATH) {
  console.error("Usage: node audit_koe3.mjs <koe3_persona.mjs> [KOE-P-01_dir] [out.json]");
  process.exit(2);
}

// 4 系統のレンダラ変種をソース置換で動的生成（現行版・有声非周期のみ修正・無声振幅のみ修正・両方修正・さらに周期下限0.15も解除）
const srcOrig = fs.readFileSync(KOE3_PATH, "utf8");
const tmpDir = path.dirname(path.resolve(KOE3_PATH));

function makeVariant(tag, transform) {
  const code = transform(srcOrig);
  const p = path.join(tmpDir, `_koe3_var_${tag}.mjs`);
  fs.writeFileSync(p, code, "utf8");
  return p;
}

const LINE_APER = "const gN = tdSq > 1e-12 ? clamp(wantAperRms / Math.sqrt(tdSq / (2 * nhW)), 0.0, 6.0) : 0.0;";
const LINE_UNV  = "const g = tdSq > 1e-12 ? clamp(targetRms / Math.sqrt(tdSq / (2 * halfW)), 0.0, 8.0) : 0.0;";
const LINE_PER  = "const gainFix = clamp(targetRms / Math.sqrt(Math.max(1e-12, totalHarmaperPow)), 0.15, 6.5);";

// 有声非周期・無声振幅の上限クランプ解除（tdSq が極小でも安全に上限 1e6、実質無制限）
const FIX_APER = "const gN = tdSq > 1e-18 ? Math.min(wantAperRms / Math.sqrt(tdSq / (2 * nhW)), 1e6) : 0.0;";
const FIX_UNV  = "const g = tdSq > 1e-18 ? Math.min(targetRms / Math.sqrt(tdSq / (2 * halfW)), 1e6) : 0.0;";
const FIX_PER  = "const gainFix = totalHarmaperPow > 1e-18 ? Math.min(targetRms / Math.sqrt(totalHarmaperPow), 1e6) : 0.0;";

const hasAper = srcOrig.includes(LINE_APER);
const hasUnv = srcOrig.includes(LINE_UNV);
const hasPer = srcOrig.includes(LINE_PER);
console.log(`Source signatures found: aper_clamp=${hasAper}, unv_clamp=${hasUnv}, per_clamp=${hasPer}`);

const variantPaths = {
  current: KOE3_PATH,
  fix_voiced_aper: makeVariant("fix_voiced_aper", s => s.replace(LINE_APER, FIX_APER)),
  fix_unvoiced_amp: makeVariant("fix_unvoiced_amp", s => s.replace(LINE_UNV, FIX_UNV)),
  fix_both_astra: makeVariant("fix_both_astra", s => s.replace(LINE_APER, FIX_APER).replace(LINE_UNV, FIX_UNV)),
  fix_all3_incl_per: makeVariant("fix_all3_incl_per", s => s.replace(LINE_APER, FIX_APER).replace(LINE_UNV, FIX_UNV).replace(LINE_PER, FIX_PER)),
};

const mods = {};
for (const [k, p] of Object.entries(variantPaths)) {
  mods[k] = await import(pathToFileURL(p).href);
}

// === 独立計測関数（KOE3内部関数に依存しない） ===

function hzToErb(f) { return 21.4 * Math.log10(1 + 0.00437 * f); }
function erbToHz(e) { return (Math.pow(10, e / 21.4) - 1) / 0.00437; }

function buildErb64(sr) {
  const e0 = hzToErb(70), e1 = hzToErb(Math.min(10800, 0.46 * sr));
  const f = new Float64Array(64);
  for (let i = 0; i < 64; i++) f[i] = erbToHz(e0 + (e1 - e0) * (i / 63));
  return f;
}

function frameErb64Db(pcm, sr, hopMs = 10) {
  const win = 512, hop = Math.round(sr * hopMs / 1000);
  const n = Math.max(1, Math.floor((pcm.length - win) / hop));
  const erbHz = buildErb64(sr);
  const re = new Float64Array(win), im = new Float64Array(win);
  const frames = [];
  const rmsLog = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const off = i * hop;
    let sq = 0;
    for (let j = 0; j < win; j++) {
      const x = pcm[off + j] || 0;
      sq += x * x;
      const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * j / (win - 1));
      re[j] = x * w;
      im[j] = 0;
    }
    rmsLog[i] = Math.log10(Math.sqrt(sq / win) + 1e-6);
    fftRadix2(re, im, false);
    const pow = new Float64Array(win / 2 + 1);
    for (let b = 0; b <= win / 2; b++) pow[b] = re[b] * re[b] + im[b] * im[b];
    const erb = new Float64Array(64);
    for (let k = 0; k < 64; k++) {
      const fk = erbHz[k];
      const bw = Math.max(sr / win, 0.12 * fk);
      const b0 = Math.max(1, Math.floor((fk - bw * 0.5) * win / sr));
      const b1 = Math.min(win / 2, Math.ceil((fk + bw * 0.5) * win / sr));
      let s = 0, c = 0;
      for (let b = b0; b <= b1; b++) { s += pow[b]; c++; }
      erb[k] = 10 * Math.log10(s / Math.max(1, c) + 1e-12);
    }
    frames.push(erb);
  }
  return { frames, rmsLog };
}

// 独立自己相関 F0 推定（70–550 Hz）
function estimateF0Median(pcm, sr) {
  const win = 512, hop = 240;
  const minLag = Math.max(2, Math.floor(sr / 550));
  const maxLag = Math.min(win - 2, Math.ceil(sr / 70));
  const f0s = [];
  for (let off = 0; off + win < pcm.length; off += hop) {
    let e0 = 0;
    for (let j = 0; j < win; j++) e0 += pcm[off + j] * pcm[off + j];
    if (e0 / win < 1e-5) continue;
    let bestLag = -1, bestR = 0.35;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let num = 0, d1 = 0, d2 = 0;
      const len = win - lag;
      for (let j = 0; j < len; j++) {
        const a = pcm[off + j], b = pcm[off + j + lag];
        num += a * b; d1 += a * a; d2 += b * b;
      }
      const r = num / Math.sqrt(d1 * d2 + 1e-12);
      if (r > bestR) { bestR = r; bestLag = lag; }
    }
    if (bestLag > 0) f0s.push(sr / bestLag);
  }
  if (!f0s.length) return 0;
  f0s.sort((a, b) => a - b);
  return f0s[Math.floor(f0s.length / 2)];
}

// 包絡相互相関による時間軸ラグ（ms）
function estimateLagMs(envA, envB, hopMs = 10) {
  const n = Math.min(envA.length, envB.length);
  let bestLag = 0, bestCorr = -1e18;
  for (let lag = -5; lag <= 5; lag++) {
    let s = 0, cnt = 0;
    for (let i = 0; i < n; i++) {
      const j = i + lag;
      if (j >= 0 && j < n) { s += envA[i] * envB[j]; cnt++; }
    }
    const c = s / Math.max(1, cnt);
    if (c > bestCorr) { bestCorr = c; bestLag = lag; }
  }
  return bestLag * hopMs;
}

function evaluateRoundtrip(origPcm, recPcm, sr) {
  const a = frameErb64Db(origPcm, sr);
  const b = frameErb64Db(recPcm, sr);
  const n = Math.min(a.frames.length, b.frames.length);

  // 有声/発話部（orig rmsLog > -2.5）と無音/静寂部（<= -2.5）に分離
  let specAct = 0, cntAct = 0, specAll = 0, cntAll = 0;
  let envAct = 0, nAct = 0, envQuiet = 0, nQuiet = 0;
  for (let i = 0; i < n; i++) {
    const isAct = a.rmsLog[i] > -2.5;
    const dEnv = Math.abs(a.rmsLog[i] - b.rmsLog[i]);
    if (isAct) { envAct += dEnv; nAct++; }
    else { envQuiet += dEnv; nQuiet++; }
    for (let k = 0; k < 64; k++) {
      const d = Math.abs(a.frames[i][k] - b.frames[i][k]);
      specAll += d; cntAll++;
      if (isAct) { specAct += d; cntAct++; }
    }
  }

  let sqA = 0, sqB = 0, pkB = 0, clipCnt = 0;
  const L = Math.min(origPcm.length, recPcm.length);
  for (let i = 0; i < L; i++) {
    sqA += origPcm[i] * origPcm[i];
    const x = recPcm[i];
    sqB += x * x;
    if (Math.abs(x) > pkB) pkB = Math.abs(x);
    if (Math.abs(x) > 0.99) clipCnt++;
  }
  const rmsDriftDb = Math.abs(10 * Math.log10((sqB + 1e-12) / (sqA + 1e-12)));
  const crestB = pkB / Math.sqrt(sqB / Math.max(1, L) + 1e-12);

  const f0Orig = estimateF0Median(origPcm, sr);
  const f0Rec = estimateF0Median(recPcm, sr);
  const f0ErrPct = f0Orig > 0 ? Math.abs(f0Rec - f0Orig) / f0Orig * 100 : 0;
  const lagMs = estimateLagMs(a.rmsLog, b.rmsLog, 10);

  // 別評価尺度（Task 4）
  const gate = evaluateUnifiedGate(recPcm, sr);
  const gateOrig = evaluateUnifiedGate(origPcm, sr);
  const failed = (gate.checks || []).filter(c => !c.pass).map(c => c.id || c.name);
  const origFailed = new Set((gateOrig.checks || []).filter(c => !c.pass).map(c => c.id || c.name));
  const newFails = failed.filter(f => !origFailed.has(f));
  const cbl = measureCrossBandLink1D(recPcm, sr);
  const air = measureAirCaress1D(recPcm, sr);

  return {
    spec_mae_active_db: Number((specAct / Math.max(1, cntAct)).toFixed(2)),
    spec_mae_all_db: Number((specAll / Math.max(1, cntAll)).toFixed(2)),
    active_env_d: Number((envAct / Math.max(1, nAct)).toFixed(4)),
    quiet_env_d: nQuiet > 0 ? Number((envQuiet / nQuiet).toFixed(4)) : null,
    rms_drift_db: Number(rmsDriftDb.toFixed(2)),
    f0_orig_hz: Number(f0Orig.toFixed(1)),
    f0_rec_hz: Number(f0Rec.toFixed(1)),
    f0_err_pct: Number(f0ErrPct.toFixed(2)),
    lag_ms: lagMs,
    peak: Number(pkB.toFixed(3)),
    crest: Number(crestB.toFixed(2)),
    clip_cnt: clipCnt,
    gate_passed: (gate.checks || []).filter(c => c.pass).length,
    gate_total: (gate.checks || []).length,
    new_gate_fails: newFails,
    cbl_cos: Number((cbl.diffCosine ?? 0).toFixed(3)),
    air_caress_pct: Number((air.caressScorePct ?? 0).toFixed(1)),
    click_flag: Boolean(air.electricClickFlag),
  };
}

// === Task 3: 6 種の反例ストレス波形（24 kHz 決定論的生成） ===

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s / 4294967296) * 2 - 1;
  };
}

function biquadBandpass(x, sr, fc, Q) {
  const w0 = 2 * Math.PI * fc / sr;
  const alpha = Math.sin(w0) / (2 * Q);
  const b0 = alpha, b1 = 0, b2 = -alpha;
  const a0 = 1 + alpha, a1 = -2 * Math.cos(w0), a2 = 1 - alpha;
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i];
    const yi = (b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    y[i] = yi;
    x2 = x1; x1 = xi; y2 = y1; y1 = yi;
  }
  return y;
}

function synthFormantVoice({ sr = 24000, durSec = 1.2, f0Fn, ampFn, breathMix = 0.04, formants = [700, 1200, 2600], seed = 1 }) {
  const n = Math.round(sr * durSec);
  const raw = new Float32Array(n);
  const rng = makeRng(seed);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const f0 = f0Fn(t);
    const amp = ampFn(t);
    let voiced = 0;
    if (f0 > 50 && amp > 0) {
      phase += f0 / sr;
      if (phase >= 1) phase -= 1;
      // 声門パルス近似（倍音豊か）
      const g = Math.sin(2 * Math.PI * phase) + 0.55 * Math.sin(4 * Math.PI * phase + 0.4)
        + 0.35 * Math.sin(6 * Math.PI * phase + 0.8) + 0.22 * Math.sin(8 * Math.PI * phase + 1.1)
        + 0.14 * Math.sin(10 * Math.PI * phase + 1.3) + 0.08 * Math.sin(12 * Math.PI * phase + 1.5);
      voiced = g * 0.45;
    }
    const noise = rng() * breathMix;
    raw[i] = (voiced * (1 - breathMix) + noise) * amp;
  }
  // 3 フォルマント並列共振
  const y1 = biquadBandpass(raw, sr, formants[0], 6.0);
  const y2 = biquadBandpass(raw, sr, formants[1], 8.0);
  const y3 = biquadBandpass(raw, sr, formants[2], 10.0);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = 0.55 * y1[i] + 0.35 * y2[i] + 0.18 * y3[i] + 0.12 * raw[i];
  return out;
}

function buildStressCases(sr = 24000) {
  const rngP = makeRng(42);
  // 1) 高音 (430-480 Hz, ソプラノ・高音ぶりっ子)
  const high_pitch = synthFormantVoice({
    sr, durSec: 1.2,
    f0Fn: t => 440 + 35 * Math.sin(2 * Math.PI * 2.2 * t),
    ampFn: t => (t < 0.15 || t > 1.05) ? 0.0 : 0.25 * Math.sin(Math.PI * (t - 0.15) / 0.9),
    formants: [800, 1500, 3100], seed: 11,
  });
  // 2) 低音 (82-92 Hz, 低い男声)
  const low_pitch = synthFormantVoice({
    sr, durSec: 1.2,
    f0Fn: t => 86 + 6 * Math.sin(2 * Math.PI * 1.5 * t),
    ampFn: t => (t < 0.15 || t > 1.05) ? 0.0 : 0.25 * Math.sin(Math.PI * (t - 0.15) / 0.9),
    formants: [500, 1050, 2400], seed: 22,
  });
  // 3) 囁き (完全非周期・極小音圧・息主体)
  const whisper = synthFormantVoice({
    sr, durSec: 1.2,
    f0Fn: () => 0,
    ampFn: t => (t < 0.15 || t > 1.05) ? 0.0 : 0.12 * Math.sin(Math.PI * (t - 0.15) / 0.9),
    breathMix: 1.0, formants: [900, 2100, 3800], seed: 33,
  });
  // 4) 破裂音 (無音→急峻バースト /p, t, k/ → 母音立ち上がり × 3連)
  const plosive = synthFormantVoice({
    sr, durSec: 1.2,
    f0Fn: t => {
      const m = t % 0.4;
      return m >= 0.14 && m <= 0.36 ? 260 - 40 * (m - 0.14) : 0;
    },
    ampFn: t => {
      const m = t % 0.4;
      if (m >= 0.14 && m <= 0.36) return 0.26 * Math.min(1, (m - 0.14) / 0.02);
      return 0.0;
    },
    breathMix: 0.06, formants: [720, 1350, 2750], seed: 44,
  });
  // 破裂バースト (15ms の高域インパルス乱流) を各 0.11s に注入
  for (const t0 of [0.11, 0.51, 0.91]) {
    const i0 = Math.round(t0 * sr), len = Math.round(0.018 * sr);
    for (let k = 0; k < len; k++) {
      const env = Math.exp(-k / (0.005 * sr));
      plosive[i0 + k] += 0.32 * env * rngP();
    }
  }
  // 5) 長母音 (1.6秒持続＋5.5Hzビブラート)
  const long_vowel = synthFormantVoice({
    sr, durSec: 1.6,
    f0Fn: t => 290 + 12 * Math.sin(2 * Math.PI * 5.5 * t),
    ampFn: t => (t < 0.1 || t > 1.5) ? 0.0 : 0.24,
    breathMix: 0.05, formants: [750, 1300, 2700], seed: 55,
  });
  // 6) 語尾フェードアウト (有声→気息混入→極小音圧→無音)
  const phrase_tail = synthFormantVoice({
    sr, durSec: 1.2,
    f0Fn: t => t < 0.95 ? 310 - 110 * Math.max(0, (t - 0.4) / 0.55) : 0,
    ampFn: t => t < 0.1 ? 0 : (t < 0.45 ? 0.25 : (t < 0.98 ? 0.25 * Math.exp(-(t - 0.45) * 6.5) : 0.0)),
    breathMix: 0.18, formants: [680, 1280, 2650], seed: 66,
  });

  return { high_pitch, low_pitch, whisper, plosive, long_vowel, phrase_tail };
}

const report = { hanamaru: {}, stress: {} };
const vNames = Object.keys(variantPaths);

// === 1. 満別花丸 実データ監査（指定時: 4代表文 69 & 72 = 8波形） ===
if (DATA_DIR && fs.existsSync(DATA_DIR)) {
  const waves = [];
  for (const s of [0, 1, 4, 7]) {
    for (const spk of ["69", "72"]) {
      const { pcm, sr } = renderKoeToWav(new Uint8Array(fs.readFileSync(path.join(DATA_DIR, `${s}_${spk}.koe`))));
      waves.push({ id: `s${String(s).padStart(2, "0")}_${spk}`, pcm, sr });
    }
  }
  console.log("\n=== PART 1 & 2: HANAMARU REAL VOICE (8 waveforms: s00,s01,s04,s07 x 69,72) ===");
  for (const vn of vNames) {
    const rows = [];
    for (const w of waves) {
      const koe3 = mods[vn].extractWavToKoe3(w.pcm, w.sr);
      const rec = mods[vn].renderKoe3ToWav(koe3);
      rows.push({ id: w.id, ...evaluateRoundtrip(w.pcm, rec, w.sr) });
    }
    const avg = k => Number((rows.reduce((a, r) => a + (r[k] ?? 0), 0) / rows.length).toFixed(3));
    const qVals = rows.map(r => r.quiet_env_d).filter(v => v !== null);
    const qMean = Number((qVals.reduce((a, b) => a + b, 0) / Math.max(1, qVals.length)).toFixed(4));
    const newFailsAll = [...new Set(rows.flatMap(r => r.new_gate_fails))];
    const summary = {
      spec_mae_active_db: avg("spec_mae_active_db"),
      spec_mae_all_db: avg("spec_mae_all_db"),
      active_env_d: avg("active_env_d"),
      quiet_env_d: qMean,
      rms_drift_db: avg("rms_drift_db"),
      f0_err_pct: avg("f0_err_pct"),
      max_abs_lag_ms: Math.max(...rows.map(r => Math.abs(r.lag_ms))),
      max_peak: Math.max(...rows.map(r => r.peak)),
      total_clips: rows.reduce((a, r) => a + r.clip_cnt, 0),
      cbl_cos: avg("cbl_cos"),
      air_caress_pct: avg("air_caress_pct"),
      new_gate_fails: newFailsAll,
    };
    report.hanamaru[vn] = { summary, rows };
    console.log(
      `  ${vn.padEnd(18)} | specAct=${summary.spec_mae_active_db.toFixed(2)}dB specAll=${summary.spec_mae_all_db.toFixed(2)}dB | actEnv=${summary.active_env_d.toFixed(3)} quietEnv=${summary.quiet_env_d.toFixed(3)} | f0Err=${summary.f0_err_pct.toFixed(2)}% lag<=${summary.max_abs_lag_ms}ms rms=${summary.rms_drift_db.toFixed(2)}dB | cbl=${summary.cbl_cos.toFixed(3)} air=${summary.air_caress_pct.toFixed(1)}% newFails=${newFailsAll.join(",") || "NONE"}`
    );
  }
}

// === 2. 6 種反例ストレス監査（current vs fix_both_astra vs fix_all3_incl_per） ===
const stress = buildStressCases(24000);
console.log("\n=== PART 3 & 4: 6 ADVERSARIAL COUNTEREXAMPLES (24 kHz) ===");
for (const [cname, pcm] of Object.entries(stress)) {
  report.stress[cname] = {};
  console.log(`\n  [${cname}]`);
  for (const vn of ["current", "fix_both_astra", "fix_all3_incl_per"]) {
    const koe3 = mods[vn].extractWavToKoe3(pcm, 24000);
    const rec = mods[vn].renderKoe3ToWav(koe3);
    const r = evaluateRoundtrip(pcm, rec, 24000);
    report.stress[cname][vn] = r;
    console.log(
      `    ${vn.padEnd(18)} | specAct=${r.spec_mae_active_db.toFixed(2)}dB specAll=${r.spec_mae_all_db.toFixed(2)}dB | actEnv=${r.active_env_d.toFixed(3)} quietEnv=${r.quiet_env_d ?? "N/A"} | f0=${r.f0_orig_hz}->${r.f0_rec_hz}Hz(${r.f0_err_pct}%) lag=${r.lag_ms}ms rms=${r.rms_drift_db}dB pk=${r.peak} clip=${r.clip_cnt} | cbl=${r.cbl_cos} air=${r.air_caress_pct}% newFails=${r.new_gate_fails.join(",") || "NONE"}`
    );
  }
}

// 一時ファイル掃除
for (const [k, p] of Object.entries(variantPaths)) {
  if (k !== "current" && fs.existsSync(p)) fs.unlinkSync(p);
}

if (OUT_JSON) {
  fs.writeFileSync(OUT_JSON, JSON.stringify(report, null, 2));
  console.log("\nSaved report ->", OUT_JSON);
}
