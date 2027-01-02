#!/usr/bin/env node
/**
 * tools/build_jidou_studio.mjs — Bundles src/mimi_jidou.mjs into a zero-CDN,
 * 100% offline-ready, file://-compatible interactive WebAudio + Canvas laboratory
 * at concepts/jidou/studio.html.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SRC_PATH = path.join(ROOT, "src", "mimi_jidou.mjs");
const OUT_PATH = path.join(ROOT, "concepts", "jidou", "studio.html");

const rawSrc = fs.readFileSync(SRC_PATH, "utf8");
const inlineCore = rawSrc
  .replace(/^export\s+(const|let|var|function|async\s+function)\s+/gm, "$1 ")
  .replace(/<\/script/gi, "<\\/script");

const html = `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>MIMI-Jidou v1.5 (耳道) — Zero-Doping Pure-DSP Auditory &amp; Parrot Resynthesis Studio</title>
<style>
  :root {
    --bg: #0b1017;
    --panel: #131b26;
    --panel-2: #192433;
    --border: #263549;
    --text: #e7eef8;
    --muted: #93a6be;
    --accent: #38bdf8;
    --emerald: #34d399;
    --amber: #fbbf24;
    --rose: #fb7185;
    --violet: #a78bfa;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 20px 24px 40px;
    font-family: -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Noto Sans JP", monospace;
    background: var(--bg);
    color: var(--text);
    line-height: 1.5;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-end;
    gap: 12px;
    padding-bottom: 14px;
    border-bottom: 1px solid var(--border);
    margin-bottom: 16px;
  }
  h1 {
    margin: 0;
    font-size: 1.35rem;
    letter-spacing: 0.02em;
  }
  .subtitle {
    color: var(--muted);
    font-size: 0.85rem;
    margin-top: 4px;
  }
  .badge-row {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .badge {
    font-size: 0.76rem;
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--panel-2);
    border: 1px solid var(--border);
    color: var(--accent);
    font-weight: 600;
  }
  .controls-grid {
    display: grid;
    grid-template-columns: 1.3fr 1fr;
    gap: 14px;
    margin-bottom: 14px;
  }
  @media (max-width: 960px) {
    .controls-grid { grid-template-columns: 1fr; }
  }
  .card {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 14px 16px;
  }
  .card-title {
    font-size: 0.82rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
    margin-bottom: 10px;
    font-weight: 700;
  }
  .btn-row {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
    margin-bottom: 10px;
  }
  button, label.file-btn {
    cursor: pointer;
    background: var(--panel-2);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 7px;
    padding: 6px 11px;
    font-size: 0.82rem;
    font-weight: 600;
    transition: border-color 0.15s, background 0.15s;
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  button:hover, label.file-btn:hover {
    border-color: var(--accent);
    background: #1f2e42;
  }
  button.primary {
    background: #0f3652;
    border-color: #38bdf8;
    color: #e0f2fe;
  }
  button.parrot {
    background: #0f3b2f;
    border-color: #34d399;
    color: #d1fae5;
  }
  button.warn {
    background: #3f1a28;
    border-color: #fb7185;
    color: #ffe4e6;
  }
  .field-row {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
    margin-top: 8px;
    font-size: 0.82rem;
  }
  input[type="text"] {
    background: var(--bg);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 5px 9px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.82rem;
    flex: 1;
    min-width: 170px;
  }
  input[type="range"] { width: 110px; accent-color: var(--accent); }
  .kpi-strip {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 10px;
    margin-bottom: 14px;
  }
  .kpi {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 9px;
    padding: 10px 13px;
  }
  .kpi-label {
    font-size: 0.74rem;
    color: var(--muted);
  }
  .kpi-val {
    font-size: 1.15rem;
    font-weight: 700;
    margin-top: 2px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  .viz-stack {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .canvas-card {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 10px 14px 12px;
  }
  .canvas-hdr {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 0.8rem;
    color: var(--muted);
    margin-bottom: 6px;
  }
  canvas {
    width: 100%;
    height: 150px;
    display: block;
    background: #080c12;
    border-radius: 6px;
    border: 1px solid #1b2737;
  }
  #cvErb { height: 190px; }
  table.oracle-tbl { width: 100%; border-collapse: collapse; font-size: 0.78rem; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  table.oracle-tbl th, table.oracle-tbl td { padding: 5px 8px; border-bottom: 1px solid #1f2c3d; text-align: left; }
  table.oracle-tbl th { color: var(--muted); font-weight: 600; }
  .legend {
    display: flex;
    gap: 12px;
    font-size: 0.75rem;
  }
  .dot {
    display: inline-block;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    margin-right: 4px;
  }
</style>
</head>
<body>
<header>
  <div>
    <h1>MIMI-Jidou v1.5（耳道）— Pure-DSP Auditory &amp; 12 B/10 ms Single-Chokepoint Studio</h1>
    <div class="subtitle">Zero Neural Weights (0 B) · Zero N-gram Dictionary (0 B) · 2-Axis Fant VesselOp⁻¹ · 2nd-Order Articulatory ODE DP</div>
  </div>
  <div class="badge-row">
    <span class="badge">9.6 kbps (12 B / 10 ms)</span>
    <span class="badge">0 / 20 Non-Speech Hallucination</span>
    <span class="badge">Offline Standalone HTML5</span>
  </div>
</header>

<div class="controls-grid">
  <div class="card">
    <div class="card-title">1. Physiological &amp; Adversarial Presets</div>
    <div class="btn-row">
      <button id="btnMaleSakki" class="primary">Male 92 Hz (λ=0.82)「さっき」</button>
      <button id="btnFemSakki" class="primary">Female 265 Hz (λ=1.22)「さっき」</button>
      <button id="btnSopAoieu" class="primary">Soprano 315 Hz (λ=1.16)「あおいえう」</button>
      <button id="btnSasshi">Geminate Fric「さっし」</button>
      <button id="btnAiueo">5-Vowel「あいうえお」</button>
      <button id="btnTaiikukan">Full /ii/「たいいくかん」</button>
      <button id="btnTaikukan">Reduced /i/「たいくかん」</button>
      <button id="btnNoiseTrap" class="warn">Non-Speech Click + Pink Trap</button>
    </div>
    <div class="field-row">
      <span>Phones:</span>
      <input type="text" id="inPhones" value="sil s a cl k i sil" />
      <span>F0: <strong id="lblF0">165</strong>Hz</span>
      <input type="range" id="rngF0" min="80" max="340" value="165" />
      <span>λ₀: <strong id="lblLam">1.00</strong></span>
      <input type="range" id="rngLam" min="0.78" max="1.28" step="0.02" value="1.00" />
      <button id="btnSynthCustom">Synthesize &amp; Listen</button>
    </div>
  </div>

  <div class="card">
    <div class="card-title">2. WAV / Mic Input, Guide Alignment &amp; Closed-Loop Parrot</div>
    <div class="btn-row">
      <label class="file-btn">📂 Load WAV<input type="file" id="inWavFile" accept=".wav,audio/wav" style="display:none" /></label>
      <button id="btnMic">🎙️ Record 2.2s Mic</button>
      <button id="btnPlayOrig" class="primary">▶ Play Input</button>
      <button id="btnPlayParrot" class="parrot">🦜 Play 12B/10ms Parrot</button>
      <button id="btnDlParrot">⬇ Parrot .wav</button>
    </div>
    <div class="field-row">
      <span>Optional Align Guide:</span>
      <input type="text" id="inGuide" placeholder="(empty = Free Decode, or e.g. sil,s,a,cl,k,i,sil)" />
      <button id="btnReEval">Re-Decode</button>
    </div>
  </div>
</div>

<div class="kpi-strip">
  <div class="kpi"><div class="kpi-label">Decoded Kana (No LM)</div><div class="kpi-val" id="kpiKana">—</div></div>
  <div class="kpi"><div class="kpi-label">Decoded Phones</div><div class="kpi-val" id="kpiPhones" style="font-size:0.92rem">—</div></div>
  <div class="kpi"><div class="kpi-label">Speech Field P_utt</div><div class="kpi-val" id="kpiPutt">—</div></div>
  <div class="kpi"><div class="kpi-label">Est Vessel λ₀ (Phar / Oral)</div><div class="kpi-val" id="kpiVessel">—</div></div>
  <div class="kpi"><div class="kpi-label">Est Median F₀ &amp; α_Oq</div><div class="kpi-val" id="kpiF0">—</div></div>
  <div class="kpi"><div class="kpi-label">12B Packet &amp; Parrot MAE</div><div class="kpi-val" id="kpiParrot">—</div></div>
</div>

<div class="viz-stack">
  <div class="canvas-card">
    <div class="canvas-hdr">
      <span><strong>A. Waveform, Continuous Speech-Presence Field p_sp(t) &amp; Semi-Markov Segments</strong></span>
      <div class="legend">
        <span><i class="dot" style="background:#38bdf8"></i>Waveform</span>
        <span><i class="dot" style="background:#34d399"></i>p_sp(t)</span>
        <span><i class="dot" style="background:#fbbf24"></i>Phone Bounds</span>
      </div>
    </div>
    <canvas id="cvWave"></canvas>
  </div>

  <div class="canvas-card">
    <div class="canvas-hdr">
      <span><strong>B. T₀-Demodulated Canonical 24-ERB Cochlear Spectrogram &amp; 2nd-Order ODE F₁ / F₂ / F₃</strong></span>
      <div class="legend">
        <span><i class="dot" style="background:#fb7185"></i>F₁(t)</span>
        <span><i class="dot" style="background:#34d399"></i>F₂(t)</span>
        <span><i class="dot" style="background:#38bdf8"></i>F₃(t)</span>
      </div>
    </div>
    <canvas id="cvErb"></canvas>
  </div>

  <div class="canvas-card">
    <div class="canvas-hdr">
      <span><strong>C. 12 B / 10 ms Physiological &amp; Aerodynamic State Trajectories</strong></span>
      <div class="legend">
        <span><i class="dot" style="background:#38bdf8"></i>P_sub</span>
        <span><i class="dot" style="background:#fb7185"></i>P_oral (Stop Charge)</span>
        <span><i class="dot" style="background:#fbbf24"></i>Constriction c(t)</span>
        <span><i class="dot" style="background:#a78bfa"></i>Velum Nasal</span>
      </div>
    </div>
    <canvas id="cvTraj"></canvas>
  </div>

  <div class="canvas-card">
    <div class="canvas-hdr">
      <span><strong>D. Closed-Loop Parrot Resynthesis Self-Falsification Residual |ERB_in − ERB_parrot| (dB)</strong></span>
      <div class="legend">
        <span>0 dB (Dark) → 12+ dB (Bright Amber/Rose Blind-Spot Oracle)</span>
      </div>
    </div>
    <canvas id="cvResid"></canvas>
  </div>

  <div class="canvas-card">
    <div class="canvas-hdr">
      <span><strong>E. Closed-Loop Blind-Spot Residual Oracle (Per-Manner &amp; Top Phoneme 3-Subband Breakdown)</strong></span>
      <div class="legend"><span id="lblOracleSummary">—</span></div>
    </div>
    <div id="oracleTableWrap"></div>
  </div>
</div>

<script>
const JIDOU = (() => {
${inlineCore}
  return {
    JIDOU_SR,
    JIDOU_N_ERB,
    ERB_BANK,
    hzToErbRate,
    erbRateToHz,
    extractJidouFrontend,
    reconstructFrontendFromJidou12B,
    decodeJidouFrom12B,
    evaluateMimiJidou,
    resynthesizeFromJidou12B,
    synthJidouPhysiologicalUtterance,
    makeJidouNonSpeechSuite,
    auditJidouBlindSpots,
  };
})();

let audioCtx = null;
let currentInput = { samples: new Float64Array(0), sr: 16000 };
let currentParrot = { samples: new Float64Array(0), sr: 16000 };

function ensureAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === "suspended") audioCtx.resume();
  return audioCtx;
}

function playBuffer(samples, sr) {
  if (!samples || samples.length === 0) return;
  const ctx = ensureAudio();
  const buf = ctx.createBuffer(1, samples.length, sr);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < samples.length; i++) ch[i] = samples[i];
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start();
}

function encodePcm16WavBlob(samples, sr) {
  const n = samples.length;
  const buf = new ArrayBuffer(44 + n * 2);
  const dv = new DataView(buf);
  const wr = (off, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i)); };
  wr(0, "RIFF");
  dv.setUint32(4, 36 + n * 2, true);
  wr(8, "WAVE");
  wr(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, sr, true);
  dv.setUint32(28, sr * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  wr(36, "data");
  dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const c = Math.max(-1, Math.min(1, samples[i]));
    dv.setInt16(44 + i * 2, Math.round(c * 32767), true);
  }
  return new Blob([buf], { type: "audio/wav" });
}

function prepCanvas(id) {
  const cv = document.getElementById(id);
  const dpr = window.devicePixelRatio || 1;
  const rect = cv.getBoundingClientRect();
  cv.width = Math.max(320, Math.floor(rect.width * dpr));
  cv.height = Math.max(120, Math.floor(rect.height * dpr));
  const ctx = cv.getContext("2d");
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, rect.width, rect.height);
  return { ctx, w: rect.width, h: rect.height };
}

function renderAll(samples, sr) {
  currentInput = { samples, sr };
  const rawGuide = document.getElementById("inGuide").value.trim();
  const guidePhones = rawGuide ? rawGuide.split(/[\\s,]+/).filter(Boolean) : undefined;

  const fe = JIDOU.extractJidouFrontend(samples, sr, { forceAnalyze: true });
  const ev = JIDOU.evaluateMimiJidou(samples, sr, {
    ...(guidePhones ? { guidePhones } : {}),
    returnResynth: true,
  });
  currentParrot = ev.resynth || { samples: new Float64Array(0), sr: 16000 };
  const feParrot = currentParrot.samples.length > 0
    ? JIDOU.extractJidouFrontend(currentParrot.samples, currentParrot.sr, { forceAnalyze: true })
    : null;

  document.getElementById("kpiKana").textContent = ev.hasSpeech ? (ev.kana || "(無音)") : "∅ [NON-SPEECH]";
  document.getElementById("kpiKana").style.color = ev.hasSpeech ? "#34d399" : "#fb7185";
  const ev12 = ev.hasSpeech ? JIDOU.evaluateMimiJidou(samples, sr, { ...(guidePhones ? { guidePhones } : {}), strict12B: true, closedLoop: false }) : null;
  const evP2 = ev.hasSpeech && currentParrot.samples.length > 0 ? JIDOU.evaluateMimiJidou(currentParrot.samples, currentParrot.sr, { ...(guidePhones ? { guidePhones } : {}), closedLoop: false }) : null;
  document.getElementById("kpiPhones").textContent = ev.hasSpeech
    ? ev.phones.join(" ") + " | 12B: " + (ev12 ? ev12.kana : "—") + " | P2: " + (evP2 ? evP2.kana : "—")
    : "0 phones emitted";
  document.getElementById("kpiPutt").textContent = ev.pUtt.toFixed(4) + (ev.hasSpeech ? " (SPEECH)" : " (REJECT)");
  document.getElementById("kpiVessel").textContent =
    ev.vessel.lambda0.toFixed(3) + " (" + ev.vessel.lambdaPharynx.toFixed(2) + "/" + ev.vessel.lambdaOral.toFixed(2) + ")";
  document.getElementById("kpiF0").textContent =
    (ev.medianF0Hz ? ev.medianF0Hz.toFixed(1) + " Hz" : "—") + " | α=" + ev.vessel.alphaOq.toFixed(2);
  document.getElementById("kpiParrot").textContent =
    ev.packetBytes + " B | " + (ev.hasSpeech ? ev.closedLoopErbMaeDb.toFixed(2) + " dB" : "—");

  const frames = fe.frames;
  const T = Math.max(1, frames.length);

  // A. Waveform + p_sp(t) + Segments
  {
    const { ctx, w, h } = prepCanvas("cvWave");
    const midY = h * 0.56;
    ctx.strokeStyle = "#1f2c3d";
    ctx.beginPath(); ctx.moveTo(0, midY); ctx.lineTo(w, midY); ctx.stroke();

    if (samples.length > 0) {
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      const step = Math.max(1, Math.floor(samples.length / w));
      for (let x = 0; x < w; x++) {
        const i0 = Math.floor((x / w) * samples.length);
        let mn = 0, mx = 0;
        for (let k = 0; k < step && i0 + k < samples.length; k++) {
          const v = samples[i0 + k];
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
        ctx.moveTo(x, midY - mx * (h * 0.36));
        ctx.lineTo(x, midY - mn * (h * 0.36));
      }
      ctx.stroke();
    }

    if (frames.length > 0) {
      ctx.strokeStyle = "#34d399";
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let t = 0; t < frames.length; t++) {
        const x = ((t + 0.5) / T) * w;
        const p = ev.hasSpeech ? frames[t].pSp : fe.pUtt;
        const y = h - 8 - p * (h - 34);
        if (t === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    ctx.font = "11px ui-monospace, Menlo, monospace";
    for (const seg of ev.segments) {
      const x0 = (seg.startFrame / T) * w;
      const x1 = (seg.endFrame / T) * w;
      ctx.fillStyle = seg.phone === "sil" ? "rgba(147,166,190,0.10)" : "rgba(251,191,36,0.14)";
      ctx.fillRect(x0, 2, Math.max(1, x1 - x0 - 1), 20);
      ctx.strokeStyle = "rgba(251,191,36,0.55)";
      ctx.beginPath(); ctx.moveTo(x0, 0); ctx.lineTo(x0, h); ctx.stroke();
      if (x1 - x0 >= 14) {
        ctx.fillStyle = seg.phone === "sil" ? "#93a6be" : "#fde68a";
        ctx.fillText(seg.phone, x0 + 3, 16);
      }
    }
  }

  // B. 24-ERB Canonical Spectrogram + F1/F2/F3
  {
    const { ctx, w, h } = prepCanvas("cvErb");
    const B = JIDOU.JIDOU_N_ERB;
    const cw = w / T;
    const ch = h / B;
    for (let t = 0; t < frames.length; t++) {
      const row = frames[t].erb;
      for (let b = 0; b < B; b++) {
        const norm = Math.max(0, Math.min(1, (row[b] + 4.5) / 10.5));
        const r = Math.round(18 + 225 * Math.pow(norm, 1.5));
        const g = Math.round(24 + 170 * Math.pow(norm, 1.1));
        const bl = Math.round(45 + 180 * (1 - Math.abs(norm - 0.5)));
        ctx.fillStyle = \`rgb(\${r},\${g},\${bl})\`;
        ctx.fillRect(t * cw, h - (b + 1) * ch, Math.ceil(cw), Math.ceil(ch));
      }
    }
    const eMin = JIDOU.ERB_BANK.centerErb[0];
    const eMax = JIDOU.ERB_BANK.centerErb[B - 1];
    const drawFormant = (key, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      let started = false;
      for (let t = 0; t < frames.length; t++) {
        if (frames[t].pSp < 0.12 && ev.hasSpeech) { started = false; continue; }
        const e = JIDOU.hzToErbRate(frames[t][key]);
        const y = h - ((e - eMin) / (eMax - eMin)) * h;
        const x = ((t + 0.5) / T) * w;
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    if (frames.length > 0) {
      drawFormant("f1Hz", "#fb7185");
      drawFormant("f2Hz", "#34d399");
      drawFormant("f3Hz", "#38bdf8");
    }
  }

  // C. 12B/10ms Physiological Trajectories
  {
    const { ctx, w, h } = prepCanvas("cvTraj");
    const drawCurve = (fn, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      for (let t = 0; t < frames.length; t++) {
        const x = ((t + 0.5) / T) * w;
        const v = Math.max(0, Math.min(1, fn(frames[t])));
        const y = h - 8 - v * (h - 18);
        if (t === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    if (frames.length > 0) {
      drawCurve((f) => f.subglottalP, "#38bdf8");
      drawCurve((f) => f.supraglottalP, "#fb7185");
      drawCurve((f) => f.constrDeg, "#fbbf24");
      drawCurve((f) => f.velumNasal, "#a78bfa");
      // Draw 2.5ms sub-frame ballistic shutoff/release/tap markers (v1.2 Byte-6 subEdgeCode)
      for (let t = 0; t < frames.length; t++) {
        const ec = frames[t].subEdgeCode || 0;
        if (ec === 0) continue;
        const x = ((t + (ec === 7 ? 0.5 : (ec <= 3 ? 0.25 * ec : 0.25 * (ec - 3)))) / T) * w;
        ctx.strokeStyle = ec === 7 ? "#34d399" : (ec <= 3 ? "#f43f5e" : "#38bdf8");
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x, 4);
        ctx.lineTo(x, 18);
        ctx.stroke();
      }
    }
  }

  // E. Live Blind-Spot Oracle Table
  {
    const wrap = document.getElementById("oracleTableWrap");
    const sumEl = document.getElementById("lblOracleSummary");
    if (ev.hasSpeech) {
      const orc = JIDOU.auditJidouBlindSpots({
        id: "studio_clip",
        samples,
        sr,
        ...(guidePhones ? { guidePhones } : {}),
      });
      sumEl.textContent = "Overall: " + orc.overallMaeDb + " dB | Phar: " + orc.subbandMaeDb.pharyngeal_250_700Hz + " dB · Oral: " + orc.subbandMaeDb.oral_800_2700Hz + " dB · Turb: " + orc.subbandMaeDb.turbulence_3000_6000Hz + " dB";
      const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const fmtB = (v) => (v >= 0 ? "+" : "") + v;
      const rows = orc.byPhone.slice(0, 8).map((p) =>
        "<tr><td><strong>" + esc(p.key) + "</strong></td><td>" + (p.frames * 10) + " ms</td><td style='color:#fbbf24'><strong>" + p.maeDb + " dB</strong></td><td>" + p.pharyngealMaeDb + " dB (" + fmtB(p.signedBiasDb.pharyngeal) + ")</td><td>" + p.oralMaeDb + " dB (" + fmtB(p.signedBiasDb.oral) + ")</td><td>" + p.turbulenceMaeDb + " dB (" + fmtB(p.signedBiasDb.turbulence) + ")</td><td>" + esc(p.diagnosis) + "</td></tr>"
      ).join("");
      wrap.innerHTML = "<table class='oracle-tbl'><thead><tr><th>Phone</th><th>Dur</th><th>Total MAE</th><th>Pharyngeal F1</th><th>Oral F2/F3</th><th>Turb/HPC &gt;3k</th><th>Oracle Diagnosis</th></tr></thead><tbody>" + rows + "</tbody></table>";
    } else {
      sumEl.textContent = "Non-speech signal (0 active frames)";
      wrap.innerHTML = "";
    }
  }

  // D. Parrot Resynthesis Residual Heatmap (dB)
  {
    const { ctx, w, h } = prepCanvas("cvResid");
    if (feParrot && feParrot.frames.length > 0 && frames.length > 0) {
      const B = JIDOU.JIDOU_N_ERB;
      const nComp = Math.min(frames.length, feParrot.frames.length);
      const cw = w / nComp;
      const ch = h / B;
      for (let t = 0; t < nComp; t++) {
        const wSp = frames[t].pSp;
        for (let b = 0; b < B; b++) {
          const diffDb = Math.abs(frames[t].erb[b] - feParrot.frames[t].erb[b]) * 4.34294 * wSp;
          const u = Math.min(1, diffDb / 14.0);
          const r = Math.round(12 + 240 * Math.pow(u, 0.9));
          const g = Math.round(16 + 145 * Math.pow(u, 1.5));
          const bl = Math.round(28 + 60 * (1 - u));
          ctx.fillStyle = \`rgb(\${r},\${g},\${bl})\`;
          ctx.fillRect(t * cw, h - (b + 1) * ch, Math.ceil(cw), Math.ceil(ch));
        }
      }
    }
  }
}

function runPreset(phones, f0, lam) {
  document.getElementById("inPhones").value = phones.join(" ");
  document.getElementById("rngF0").value = String(f0);
  document.getElementById("lblF0").textContent = String(f0);
  document.getElementById("rngLam").value = lam.toFixed(2);
  document.getElementById("lblLam").textContent = lam.toFixed(2);
  const u = JIDOU.synthJidouPhysiologicalUtterance(phones, { baseF0Hz: f0, lambda0: lam });
  renderAll(u.samples, u.sr);
}

document.getElementById("rngF0").addEventListener("input", (e) => {
  document.getElementById("lblF0").textContent = e.target.value;
});
document.getElementById("rngLam").addEventListener("input", (e) => {
  document.getElementById("lblLam").textContent = Number(e.target.value).toFixed(2);
});

document.getElementById("btnMaleSakki").onclick = () => runPreset(["sil", "s", "a", "cl", "k", "i", "sil"], 92, 0.82);
document.getElementById("btnFemSakki").onclick = () => runPreset(["sil", "s", "a", "cl", "k", "i", "sil"], 265, 1.22);
document.getElementById("btnSopAoieu").onclick = () => runPreset(["sil", "a", "o", "i", "e", "u", "sil"], 315, 1.16);
document.getElementById("btnSasshi").onclick = () => runPreset(["sil", "s", "a", "cl", "sh", "i", "sil"], 175, 1.04);
document.getElementById("btnAiueo").onclick = () => runPreset(["sil", "a", "i", "u", "e", "o", "sil"], 165, 1.00);
document.getElementById("btnTaiikukan").onclick = () => runPreset(["sil", "t", "a", "i", "i", "k", "u", "k", "a", "N", "sil"], 175, 1.02);
document.getElementById("btnTaikukan").onclick = () => runPreset(["sil", "t", "a", "i", "k", "u", "k", "a", "N", "sil"], 175, 1.02);
document.getElementById("btnNoiseTrap").onclick = () => {
  const suite = JIDOU.makeJidouNonSpeechSuite(16000);
  const clicks = suite.find((x) => x.id === "triple_mouse_clicks").samples;
  const pink = suite.find((x) => x.id === "pink_noise").samples;
  const mix = new Float64Array(16000);
  for (let i = 0; i < 16000; i++) mix[i] = clicks[i] + 0.15 * pink[i];
  renderAll(mix, 16000);
};

document.getElementById("btnSynthCustom").onclick = () => {
  const seq = document.getElementById("inPhones").value.trim().split(/[\\s,]+/).filter(Boolean);
  const f0 = Number(document.getElementById("rngF0").value);
  const lam = Number(document.getElementById("rngLam").value);
  try {
    const u = JIDOU.synthJidouPhysiologicalUtterance(seq, { baseF0Hz: f0, lambda0: lam });
    renderAll(u.samples, u.sr);
  } catch (err) {
    alert(err.message);
  }
};

document.getElementById("btnReEval").onclick = () => renderAll(currentInput.samples, currentInput.sr);
document.getElementById("btnPlayOrig").onclick = () => playBuffer(currentInput.samples, currentInput.sr);
document.getElementById("btnPlayParrot").onclick = () => playBuffer(currentParrot.samples, currentParrot.sr);
document.getElementById("btnDlParrot").onclick = () => {
  if (!currentParrot.samples.length) return;
  const blob = encodePcm16WavBlob(currentParrot.samples, currentParrot.sr);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "mimi_jidou_parrot_12B.wav";
  a.click();
};

document.getElementById("inWavFile").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const ctx = ensureAudio();
  const ab = await file.arrayBuffer();
  const decoded = await ctx.decodeAudioData(ab);
  renderAll(Float64Array.from(decoded.getChannelData(0)), decoded.sampleRate);
});

document.getElementById("btnMic").onclick = async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const ctx = ensureAudio();
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const chunks = [];
    let total = 0;
    const targetSamples = Math.floor(ctx.sampleRate * 2.2);
    const btn = document.getElementById("btnMic");
    btn.textContent = "⏺ Recording 2.2s...";
    proc.onaudioprocess = (ev) => {
      const ch = ev.inputBuffer.getChannelData(0);
      chunks.push(new Float64Array(ch));
      total += ch.length;
      if (total >= targetSamples) {
        proc.disconnect();
        src.disconnect();
        stream.getTracks().forEach((t) => t.stop());
        btn.textContent = "🎙️ Record 2.2s Mic";
        const merged = new Float64Array(total);
        let off = 0;
        for (const c of chunks) { merged.set(c, off); off += c.length; }
        renderAll(merged, ctx.sampleRate);
      }
    };
    src.connect(proc);
    proc.connect(ctx.destination);
  } catch (err) {
    alert("Microphone access unavailable: " + err.message);
  }
};

window.addEventListener("resize", () => {
  if (currentInput.samples.length > 0) renderAll(currentInput.samples, currentInput.sr);
});
runPreset(["sil", "s", "a", "cl", "k", "i", "sil"], 265, 1.22);
</script>
</body>
</html>
`;

fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
fs.writeFileSync(OUT_PATH, html, "utf8");
console.log(`[build_jidou_studio] Built ${path.relative(ROOT, OUT_PATH)} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
