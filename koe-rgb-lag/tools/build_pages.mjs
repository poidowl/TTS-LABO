/**
 * tools/build_pages.mjs — Bundles src/{wav,lag_rgb,demo_signals}.mjs into a single
 * zero-dependency offline-capable `index.html` workbench (works via `file://` and GitHub Pages).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function stripExports(code) {
  return code
    .replace(/^import\s+\{[^}]+\}\s+from\s+["'][^"']+["'];?\s*$/gm, "")
    .replace(/^export\s+const\s+/gm, "const ")
    .replace(/^export\s+function\s+/gm, "function ");
}

const wavJs = stripExports(fs.readFileSync(path.join(rootDir, "src/wav.mjs"), "utf8"));
const lagJs = stripExports(fs.readFileSync(path.join(rootDir, "src/lag_rgb.mjs"), "utf8"));
const demoJs = stripExports(fs.readFileSync(path.join(rootDir, "src/demo_signals.mjs"), "utf8"));

const html = `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>koe-rgb-lag — FFTゼロ・1次元音声 3階層対数ラグ RGB アナライザ</title>
  <style>
    :root {
      --bg: #0c0f16;
      --panel: #151a26;
      --panel-hi: #1d2434;
      --border: #2a344a;
      --text: #e7ecf5;
      --muted: #93a1ba;
      --accent: #4da3ff;
      --red: #ff5c45;
      --green: #2fe078;
      --blue: #4da3ff;
    }
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", "Noto Sans JP", sans-serif;
      line-height: 1.45;
    }
    .wrap { max-width: 1120px; margin: 0 auto; padding: 18px 16px 36px; display: flex; flex-direction: column; gap: 14px; }
    .hdr { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; padding: 14px 18px; background: var(--panel); border: 1px solid var(--border); border-radius: 12px; }
    .hdr h1 { margin: 0; font-size: 18px; font-weight: 600; letter-spacing: 0.01em; }
    .hdr-sub { font-size: 12px; color: var(--muted); margin-top: 2px; }
    .toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    button, .file-lbl {
      appearance: none;
      border: 1px solid var(--border);
      background: var(--panel-hi);
      color: var(--text);
      font: inherit;
      font-size: 12.5px;
      padding: 7px 12px;
      border-radius: 999px;
      cursor: pointer;
      transition: background 0.14s, border-color 0.14s;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    button:hover, .file-lbl:hover { border-color: #4a5d82; background: #232c40; }
    button.is-active { background: #1c355e; border-color: var(--accent); color: #ffffff; }
    button.btn-play { background: #19422f; border-color: #2c8a5b; }
    button.btn-rec.recording { background: #5a1a1a; border-color: #ff5c45; }
    input[type="file"] { display: none; }
    .bar-row { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; padding: 11px 16px; background: var(--panel); border: 1px solid var(--border); border-radius: 12px; }
    .seg-group { display: inline-flex; background: #0e121b; border: 1px solid var(--border); border-radius: 999px; padding: 2px; gap: 2px; }
    .seg-group button { border: none; background: transparent; padding: 5px 11px; font-size: 12px; }
    .seg-group button.is-active { background: var(--panel-hi); color: #fff; }
    .dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; }
    .stage-box { position: relative; width: 100%; height: 420px; background: var(--panel); border: 1px solid var(--border); border-radius: 12px; overflow: hidden; }
    .stage-box.dragover { border-color: var(--accent); box-shadow: 0 0 0 2px rgba(77,163,255,0.3) inset; }
    canvas { display: block; width: 100%; height: 100%; cursor: crosshair; touch-action: pan-y; }
    .probe-strip { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px 16px; padding: 9px 14px; background: #10141e; border: 1px solid var(--border); border-radius: 10px; font-size: 12.5px; font-variant-numeric: tabular-nums; }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; }
    .kpi-card { padding: 11px 14px; background: var(--panel); border: 1px solid var(--border); border-radius: 10px; }
    .kpi-lbl { font-size: 11.5px; color: var(--muted); }
    .kpi-val { font-size: 16px; font-weight: 600; margin-top: 3px; font-variant-numeric: tabular-nums; }
    .slider-wrap { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 240px; }
    .slider-wrap input[type="range"] { flex: 1; accent-color: var(--accent); }
    .flags-box { font-size: 12.5px; padding: 10px 14px; border-radius: 10px; background: var(--panel); border: 1px solid var(--border); color: var(--muted); }
    .flag-warn { color: #ffb86c; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hdr">
      <div>
        <h1>koe-rgb-lag — FFTゼロ・1次元音声 3階層対数ラグ RGB アナライザ</h1>
        <div class="hdr-sub">0.25〜2.2ms 声道骨格層 ／ 2.2〜16ms 基本音程・声門層 ／ 16〜760ms リズム・母音再帰記憶層（音声ファイルDrop・マイク録音対応）</div>
      </div>
      <div class="toolbar">
        <label class="file-lbl" for="in-file">音声を開く (WAV/MP3/OGG)</label>
        <input id="in-file" type="file" accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a">
        <button type="button" id="btn-rec" class="btn-rec">マイク録音</button>
        <button type="button" id="btn-play" class="btn-play">再生 / 停止</button>
        <button type="button" id="btn-png">PNG保存</button>
      </div>
    </div>

    <div class="bar-row">
      <div class="toolbar" id="preset-chips">
        <button type="button" class="is-active" data-preset="female_natural">短声道・自然抑揚 (12.8cm・252Hz)</button>
        <button type="button" data-preset="male_falsetto">長声道・裏声偽装 (18cm・252Hz)</button>
        <button type="button" data-preset="male_chest">長声道・男地声 (18cm・120Hz)</button>
        <button type="button" data-preset="flat_robot">平坦ロボ声 (一定F0)</button>
      </div>
      <div class="seg-group" id="map-tabs">
        <button type="button" class="is-active" data-map="rgb">RGB 3値</button>
        <button type="button" data-map="lag">単色 (一致度)</button>
        <button type="button" data-map="stft">STFT (Hz)</button>
      </div>
    </div>

    <div class="bar-row" id="sub-controls">
      <div class="toolbar" id="ch-chips">
        <button type="button" class="is-active" data-ch="r"><span class="dot" style="background:var(--red)"></span>R: 非対称 (地声の芯)</button>
        <button type="button" class="is-active" data-ch="g"><span class="dot" style="background:var(--green)"></span>G: 周期・共鳴記憶</button>
        <button type="button" class="is-active" data-ch="b"><span class="dot" style="background:var(--blue)"></span>B: 乱流・破裂・息漏れ</button>
      </div>
      <div class="slider-wrap">
        <span style="font-size:12px;color:var(--muted);">τ上限:</span>
        <input id="in-tau" type="range" min="20" max="760" step="20" value="760">
        <span id="val-tau" style="font-size:12.5px;min-width:64px;text-align:right;font-variant-numeric:tabular-nums;">760 ms</span>
      </div>
      <div class="seg-group" id="scale-tabs">
        <button type="button" class="is-active" data-scale="log">対数 τ (0.25ms〜)</button>
        <button type="button" data-scale="lin">等間隔 τ</button>
      </div>
    </div>

    <div class="stage-box" id="drop-stage">
      <canvas id="plot-canvas"></canvas>
    </div>

    <div class="probe-strip">
      <span id="probe-coord">座標読取</span>
      <span id="probe-vals" style="color:var(--muted);">グラフ上を移動・クリック（またはWAVをドラッグ＆ドロップ）</span>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-lbl">Tier 1: 声道骨格中央値 (0.25〜1.9ms)</div><div class="kpi-val" id="k-cav">--</div></div>
      <div class="kpi-card"><div class="kpi-lbl">Tier 2: 基本音程 F₀ (抑揚幅)</div><div class="kpi-val" id="k-f0">--</div></div>
      <div class="kpi-card"><div class="kpi-lbl">地声の芯 R非対称 ／ 有声息漏れ B</div><div class="kpi-val" id="k-core">--</div></div>
      <div class="kpi-card"><div class="kpi-lbl">Tier 3: 長ラグ再帰 P90 ／ 肺圧減衰</div><div class="kpi-val" id="k-macro">--</div></div>
    </div>

    <div class="flags-box" id="flags-box">診断ステータス: 準備完了</div>
  </div>

  <script type="module">
${wavJs}
${lagJs}
${demoJs}

    const state = {
      activeMap: "rgb",
      yScale: "log",
      maxTauMs: 760,
      chR: true,
      chG: true,
      chB: true
    };

    let currentAudio = { samples: null, sampleRate: 48000, label: "" };
    let currentAnalysis = null;
    let probeCell = null;
    let audioCtx = null;
    let activeSource = null;
    let playStartCtxTime = 0;
    let playDurationSec = 0;
    let playRaf = 0;
    let playCursorMs = -1;
    let mediaRecorder = null;
    let recChunks = [];

    const canvas = document.getElementById("plot-canvas");
    const stage = document.getElementById("drop-stage");
    const offCanvas = document.createElement("canvas");
    const PAD = { l: 92, r: 20, t: 18, b: 40 };

    function loadSignal(samples, sr, label) {
      stopPlayback();
      currentAudio = { samples, sampleRate: sr, label };
      currentAnalysis = analyzeLagRgb(samples, sr, {
        minTauMs: 0.25,
        maxTauMs: 760,
        nLog: 172,
        nLin: 152,
        maxColumns: 190,
        includeStft: true
      });
      probeCell = [Math.floor(currentAnalysis.nT * 0.35), Math.floor(currentAnalysis.nLog * 0.38)];
      updateSummaryCards();
      render();
    }

    function updateSummaryCards() {
      if (!currentAnalysis) return;
      const s = currentAnalysis.summary;
      document.getElementById("k-cav").textContent = s.cavityMedianMs > 0
        ? s.cavityMedianMs.toFixed(2) + " ms (~" + s.cavityEquivHz + " Hz)"
        : "無声/未検出";
      document.getElementById("k-f0").textContent = s.medianF0Hz > 0
        ? s.medianF0Hz.toFixed(1) + " Hz (" + s.f0SpanSemitones.toFixed(1) + " st)"
        : "--";
      document.getElementById("k-core").textContent = "R " + Math.round(s.glottalCoreAsym * 100) + "% / B " + Math.round(s.voicedBreathLeak * 100) + "%";
      document.getElementById("k-macro").textContent = s.macroRecurrenceP90.toFixed(2) + " / " + s.lungDropDb.toFixed(1) + " dB";

      const fb = document.getElementById("flags-box");
      if (s.flags.length) {
        fb.textContent = "[" + currentAudio.label + "] 検出フラグ: " + s.flags.join(" ／ ");
        fb.className = "flags-box flag-warn";
      } else {
        fb.textContent = "[" + currentAudio.label + "] 診断: 異常硬直・芯抜け・音圧壁フラグなし（時間長 " + currentAnalysis.durationMs + " ms）";
        fb.className = "flags-box";
      }
    }

    function getVisRows(a) {
      if (state.activeMap === "stft") return a.nF;
      const taus = state.yScale === "log" ? a.logTauMs : a.linTauMs;
      let cnt = taus.length;
      for (let i = 0; i < taus.length; i++) {
        if (taus[i] > state.maxTauMs + 0.5) { cnt = Math.max(10, i); break; }
      }
      return cnt;
    }

    function monoRamp(v) {
      const u = v / 255;
      return [
        Math.round(14 + 144 * Math.pow(u, 1.35)),
        Math.round(18 + 228 * Math.pow(u, 1.05)),
        Math.round(28 + 215 * Math.pow(u, 0.78))
      ];
    }

    function render() {
      const a = currentAnalysis;
      if (!a) return;
      const rect = stage.getBoundingClientRect();
      const cssW = Math.max(320, Math.floor(rect.width || 800));
      const cssH = Math.max(260, Math.floor(rect.height || 420));
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      }
      const ctx = canvas.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#151a26";
      ctx.fillRect(0, 0, cssW, cssH);

      const plotW = Math.max(100, cssW - PAD.l - PAD.r);
      const plotH = Math.max(100, cssH - PAD.t - PAD.b);
      const visRows = getVisRows(a);
      const isLog = state.yScale === "log";
      const rgbArr = isLog ? a.logRgb : a.linRgb;
      const lagArr = isLog ? a.logLag : a.linLag;

      offCanvas.width = a.nT;
      offCanvas.height = visRows;
      const offCtx = offCanvas.getContext("2d");
      const img = offCtx.createImageData(a.nT, visRows);
      const px = img.data;

      for (let ri = 0; ri < visRows; ri++) {
        const dstRow = visRows - 1 - ri;
        for (let ti = 0; ti < a.nT; ti++) {
          const dstIdx = (dstRow * a.nT + ti) * 4;
          if (state.activeMap === "rgb") {
            const srcIdx = (ri * a.nT + ti) * 3;
            const nr = state.chR ? rgbArr[srcIdx] / 255 : 0;
            const ng = state.chG ? rgbArr[srcIdx + 1] / 255 : 0;
            const nb = state.chB ? rgbArr[srcIdx + 2] / 255 : 0;
            px[dstIdx] = Math.min(255, Math.round(9 + 246 * Math.pow(nr, 0.80)));
            px[dstIdx + 1] = Math.min(255, Math.round(12 + 243 * Math.pow(ng, 0.82)));
            px[dstIdx + 2] = Math.min(255, Math.round(18 + 237 * Math.pow(nb, 0.80)));
            px[dstIdx + 3] = 255;
          } else if (state.activeMap === "lag") {
            const [mr, mg, mb] = monoRamp(lagArr[ri * a.nT + ti]);
            px[dstIdx] = mr; px[dstIdx + 1] = mg; px[dstIdx + 2] = mb; px[dstIdx + 3] = 255;
          } else {
            const [mr, mg, mb] = monoRamp(a.stft[ri * a.nT + ti]);
            px[dstIdx] = mr; px[dstIdx + 1] = mg; px[dstIdx + 2] = mb; px[dstIdx + 3] = 255;
          }
        }
      }
      offCtx.putImageData(img, 0, 0);

      ctx.save();
      ctx.beginPath();
      ctx.rect(PAD.l, PAD.t, plotW, plotH);
      ctx.clip();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(offCanvas, PAD.l, PAD.t, plotW, plotH);

      if (state.activeMap !== "stft" && isLog) {
        const tMin = a.logTauMs[0], tMax = a.logTauMs[visRows - 1];
        ctx.strokeStyle = "rgba(255,255,255,0.28)";
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        for (const divTau of [2.2, 16.0]) {
          if (divTau > tMin * 1.1 && divTau < tMax * 0.92) {
            const frac = Math.log(divTau / tMin) / Math.log(tMax / tMin);
            const yDiv = PAD.t + (1 - frac) * plotH;
            ctx.beginPath();
            ctx.moveTo(PAD.l, yDiv);
            ctx.lineTo(PAD.l + plotW, yDiv);
            ctx.stroke();
          }
        }
        ctx.setLineDash([]);
      }

      if (playCursorMs >= 0 && playCursorMs <= a.durationMs) {
        const pxPlay = PAD.l + (playCursorMs / Math.max(1, a.durationMs)) * plotW;
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pxPlay, PAD.t);
        ctx.lineTo(pxPlay, PAD.t + plotH);
        ctx.stroke();
      }

      const cell = probeCell || [Math.floor(a.nT * 0.35), Math.min(visRows - 1, 30)];
      const ti = Math.max(0, Math.min(a.nT - 1, cell[0]));
      const ri = Math.max(0, Math.min(visRows - 1, cell[1]));
      updateProbeReadout(a, ti, ri);

      const cx = PAD.l + ((ti + 0.5) / a.nT) * plotW;
      const cy = PAD.t + (1 - (ri + 0.5) / visRows) * plotH;
      ctx.strokeStyle = "rgba(255,255,255,0.42)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, PAD.t); ctx.lineTo(cx, PAD.t + plotH);
      ctx.moveTo(PAD.l, cy); ctx.lineTo(PAD.l + plotW, cy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      ctx.strokeStyle = "#2f3b54";
      ctx.lineWidth = 1;
      ctx.strokeRect(PAD.l, PAD.t, plotW, plotH);

      ctx.fillStyle = "#9fb0c9";
      ctx.font = "12px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const maxT = a.tMs[a.nT - 1] || 500;
      const tStep = maxT > 2500 ? 500 : (maxT > 1100 ? 200 : 100);
      for (let t = 0; t <= maxT; t += tStep) {
        const x = PAD.l + (t / maxT) * plotW;
        ctx.fillText(t + "ms", x, PAD.t + plotH + 6);
      }
      ctx.fillText("経過時間 t (ms) — [" + currentAudio.label + "]", PAD.l + plotW * 0.5, PAD.t + plotH + 23);

      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      if (state.activeMap === "stft") {
        const maxF = a.fHz[a.nF - 1] || 5000;
        for (let f = 1000; f <= maxF; f += 1000) {
          const y = PAD.t + (1 - f / maxF) * plotH;
          ctx.fillText(f + "Hz", PAD.l - 6, y);
        }
      } else if (isLog) {
        const tMin = a.logTauMs[0], tMax = a.logTauMs[visRows - 1];
        const ticks = [
          [0.30, "0.3ms(3.3kHz)"],
          [0.60, "0.6ms(1.7kHz)"],
          [1.25, "1.25ms(800Hz)"],
          [4.0, "4ms(250Hz)"],
          [8.3, "8.3ms(120Hz)"],
          [25, "25ms"],
          [80, "80ms"],
          [240, "240ms"],
          [600, "600ms"]
        ];
        let lastY = 9999;
        for (const [tv, lbl] of ticks) {
          if (tv < tMin * 0.98 || tv > tMax * 1.01) continue;
          const frac = Math.log(tv / tMin) / Math.log(tMax / tMin);
          const y = PAD.t + (1 - frac) * plotH;
          if (y < PAD.t + 8 || y > PAD.t + plotH - 8 || Math.abs(lastY - y) < 15) continue;
          ctx.fillText(lbl, PAD.l - 6, y);
          lastY = y;
        }
      } else {
        const yMax = a.linTauMs[visRows - 1] || state.maxTauMs;
        const yStep = yMax <= 160 ? 40 : (yMax <= 360 ? 100 : 200);
        for (let tau = yStep; tau <= yMax; tau += yStep) {
          const y = PAD.t + (1 - tau / yMax) * plotH;
          ctx.fillText(tau + "ms", PAD.l - 6, y);
        }
      }
    }

    function updateProbeReadout(a, ti, ri) {
      const tVal = a.tMs[ti];
      if (state.activeMap === "stft") {
        const fVal = a.fHz[ri];
        const mag = Math.round((a.stft[ri * a.nT + ti] / 255) * 100);
        document.getElementById("probe-coord").textContent = "t = " + tVal + " ms · f = " + fVal + " Hz";
        document.getElementById("probe-vals").textContent = "STFT 相対強度 " + mag + "%";
        return;
      }
      const isLog = state.yScale === "log";
      const taus = isLog ? a.logTauMs : a.linTauMs;
      const rgbArr = isLog ? a.logRgb : a.linRgb;
      const tauVal = taus[ri];
      const p = (ri * a.nT + ti) * 3;
      const rPct = Math.round((rgbArr[p] / 255) * 100);
      const gPct = Math.round((rgbArr[p + 1] / 255) * 100);
      const bPct = Math.round((rgbArr[p + 2] / 255) * 100);
      const tier = tauVal < 2.2 ? "[声道骨格 " + Math.round(1000 / tauVal) + "Hz]"
        : (tauVal <= 16 ? "[基本音程 " + Math.round(1000 / tauVal) + "Hz]" : "[リズム・再帰記憶]");
      document.getElementById("probe-coord").textContent = "t = " + tVal + " ms · τ = " + (tauVal < 10 ? tauVal.toFixed(2) : Math.round(tauVal)) + " ms " + tier;
      document.getElementById("probe-vals").textContent = "R(非対称) " + rPct + "% · G(周期・共鳴) " + gPct + "% · B(乱流・息漏れ) " + bPct + "%";
    }

    function stopPlayback() {
      if (playRaf) { cancelAnimationFrame(playRaf); playRaf = 0; }
      if (activeSource) {
        try { activeSource.stop(); } catch (_) {}
        activeSource = null;
      }
      playCursorMs = -1;
      render();
    }

    function togglePlayback() {
      if (activeSource) { stopPlayback(); return; }
      if (!currentAudio.samples) return;
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const buf = audioCtx.createBuffer(1, currentAudio.samples.length, currentAudio.sampleRate);
      buf.getChannelData(0).set(currentAudio.samples);
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      src.connect(audioCtx.destination);
      playDurationSec = currentAudio.samples.length / currentAudio.sampleRate;
      playStartCtxTime = audioCtx.currentTime;
      activeSource = src;
      src.onended = () => { if (activeSource === src) stopPlayback(); };
      src.start();

      const tick = () => {
        if (!activeSource) return;
        const elapsed = audioCtx.currentTime - playStartCtxTime;
        playCursorMs = elapsed * 1000;
        render();
        if (elapsed < playDurationSec) playRaf = requestAnimationFrame(tick);
      };
      playRaf = requestAnimationFrame(tick);
    }

    async function handleFileObj(file) {
      if (!file) return;
      const ab = await file.arrayBuffer();
      try {
        const dec = decodeWav(ab);
        loadSignal(dec.samples, dec.sampleRate, file.name);
      } catch (_) {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const audioBuf = await audioCtx.decodeAudioData(ab.slice(0));
        const ch0 = audioBuf.getChannelData(0);
        loadSignal(Float32Array.from(ch0), audioBuf.sampleRate, file.name);
      }
      document.querySelectorAll("#preset-chips button").forEach(b => b.classList.remove("is-active"));
    }

    document.getElementById("in-file").addEventListener("change", e => handleFileObj(e.target.files[0]));
    stage.addEventListener("dragover", e => { e.preventDefault(); stage.classList.add("dragover"); });
    stage.addEventListener("dragleave", () => stage.classList.remove("dragover"));
    stage.addEventListener("drop", e => {
      e.preventDefault();
      stage.classList.remove("dragover");
      if (e.dataTransfer.files.length) handleFileObj(e.dataTransfer.files[0]);
    });

    document.getElementById("btn-play").addEventListener("click", togglePlayback);
    document.getElementById("btn-png").addEventListener("click", () => {
      const a = document.createElement("a");
      a.download = (currentAudio.label || "koe_rgb_lag").replace(/[^a-zA-Z0-9_-]+/g, "_") + ".png";
      a.href = canvas.toDataURL("image/png");
      a.click();
    });

    document.getElementById("btn-rec").addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      if (mediaRecorder && mediaRecorder.state === "recording") {
        mediaRecorder.stop();
        btn.classList.remove("recording");
        btn.textContent = "マイク録音";
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        recChunks = [];
        mediaRecorder = new MediaRecorder(stream);
        mediaRecorder.ondataavailable = e => { if (e.data.size > 0) recChunks.push(e.data); };
        mediaRecorder.onstop = async () => {
          stream.getTracks().forEach(t => t.stop());
          const blob = new Blob(recChunks, { type: mediaRecorder.mimeType });
          const ab = await blob.arrayBuffer();
          if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
          const audioBuf = await audioCtx.decodeAudioData(ab);
          loadSignal(Float32Array.from(audioBuf.getChannelData(0)), audioBuf.sampleRate, "マイク録音");
          document.querySelectorAll("#preset-chips button").forEach(b => b.classList.remove("is-active"));
        };
        mediaRecorder.start();
        btn.classList.add("recording");
        btn.textContent = "録音停止 (解析)";
      } catch (err) {
        alert("マイク取得に失敗しました: " + err.message);
      }
    });

    document.querySelectorAll("#preset-chips button").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#preset-chips button").forEach(b => b.classList.toggle("is-active", b === btn));
        const clip = synthDemoVoice(btn.dataset.preset, 48000);
        loadSignal(clip.samples, clip.sampleRate, btn.textContent);
      });
    });

    document.querySelectorAll("#map-tabs button").forEach(btn => {
      btn.addEventListener("click", () => {
        state.activeMap = btn.dataset.map;
        document.querySelectorAll("#map-tabs button").forEach(b => b.classList.toggle("is-active", b === btn));
        document.getElementById("sub-controls").style.display = state.activeMap === "stft" ? "none" : "flex";
        render();
      });
    });

    document.querySelectorAll("#scale-tabs button").forEach(btn => {
      btn.addEventListener("click", () => {
        state.yScale = btn.dataset.scale;
        document.querySelectorAll("#scale-tabs button").forEach(b => b.classList.toggle("is-active", b === btn));
        probeCell = null;
        render();
      });
    });

    document.querySelectorAll("#ch-chips button").forEach(btn => {
      btn.addEventListener("click", () => {
        const ch = btn.dataset.ch;
        if (ch === "r") state.chR = !state.chR;
        else if (ch === "g") state.chG = !state.chG;
        else state.chB = !state.chB;
        if (!state.chR && !state.chG && !state.chB) { state.chR = true; state.chG = true; state.chB = true; }
        document.querySelectorAll("#ch-chips button").forEach(b => {
          const c = b.dataset.ch;
          b.classList.toggle("is-active", c === "r" ? state.chR : (c === "g" ? state.chG : state.chB));
        });
        render();
      });
    });

    document.getElementById("in-tau").addEventListener("input", e => {
      state.maxTauMs = Number(e.target.value) || 760;
      document.getElementById("val-tau").textContent = state.maxTauMs + " ms";
      render();
    });

    function onPointer(ev) {
      const a = currentAnalysis;
      if (!a) return;
      const rect = canvas.getBoundingClientRect();
      const x = ev.clientX - rect.left - PAD.l;
      const y = ev.clientY - rect.top - PAD.t;
      const plotW = Math.max(100, rect.width - PAD.l - PAD.r);
      const plotH = Math.max(100, rect.height - PAD.t - PAD.b);
      if (x < 0 || y < 0 || x > plotW || y > plotH) return;
      const visRows = getVisRows(a);
      probeCell = [
        Math.max(0, Math.min(a.nT - 1, Math.floor((x / plotW) * a.nT))),
        Math.max(0, Math.min(visRows - 1, Math.floor((1 - y / plotH) * visRows)))
      ];
      render();
    }

    canvas.addEventListener("pointermove", onPointer);
    canvas.addEventListener("pointerdown", onPointer);
    new ResizeObserver(() => render()).observe(stage);

    const initClip = synthDemoVoice("female_natural", 48000);
    loadSignal(initClip.samples, initClip.sampleRate, "短声道・自然抑揚 (12.8cm・252Hz)");
  <\/script>
</body>
</html>
`;

fs.writeFileSync(path.join(rootDir, "index.html"), html, "utf8");
console.log("Built standalone index.html:", (Buffer.byteLength(html) / 1024).toFixed(1), "KB");
