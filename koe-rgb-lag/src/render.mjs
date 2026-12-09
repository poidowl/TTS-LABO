/**
 * src/render.mjs — Zero-dependency Pure JS PNG, SVG, and Text Report renderers.
 * PNG encoding uses only Node's built-in `node:zlib` (`deflateSync`) + pure JS CRC32.
 */

import zlib from "node:zlib";

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(typeStr, dataBytes) {
  const len = dataBytes.length;
  const out = new Uint8Array(12 + len);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, len, false);
  for (let i = 0; i < 4; i++) out[4 + i] = typeStr.charCodeAt(i);
  out.set(dataBytes, 8);
  dv.setUint32(8 + len, crc32(out.subarray(4, 8 + len)), false);
  return out;
}

// Compact 5x7 ASCII bitmap font for zero-dependency PNG axis labels
const FONT_5X7 = {
  "0": [0x0e,0x11,0x13,0x15,0x19,0x11,0x0e], "1": [0x04,0x0c,0x04,0x04,0x04,0x04,0x0e],
  "2": [0x0e,0x11,0x01,0x06,0x08,0x10,0x1f], "3": [0x1f,0x02,0x04,0x02,0x01,0x11,0x0e],
  "4": [0x02,0x06,0x0a,0x12,0x1f,0x02,0x02], "5": [0x1f,0x10,0x1e,0x01,0x01,0x11,0x0e],
  "6": [0x06,0x08,0x10,0x1e,0x11,0x11,0x0e], "7": [0x1f,0x01,0x02,0x04,0x08,0x08,0x08],
  "8": [0x0e,0x11,0x11,0x0e,0x11,0x11,0x0e], "9": [0x0e,0x11,0x11,0x0f,0x01,0x02,0x0c],
  "A": [0x0e,0x11,0x11,0x1f,0x11,0x11,0x11], "B": [0x1e,0x11,0x11,0x1e,0x11,0x11,0x1e],
  "C": [0x0e,0x11,0x10,0x10,0x10,0x11,0x0e], "D": [0x1c,0x12,0x11,0x11,0x11,0x12,0x1c],
  "E": [0x1f,0x10,0x10,0x1e,0x10,0x10,0x1f], "F": [0x1f,0x10,0x10,0x1e,0x10,0x10,0x10],
  "G": [0x0e,0x11,0x10,0x17,0x11,0x11,0x0f], "H": [0x11,0x11,0x11,0x1f,0x11,0x11,0x11],
  "I": [0x0e,0x04,0x04,0x04,0x04,0x04,0x0e], "L": [0x10,0x10,0x10,0x10,0x10,0x10,0x1f],
  "M": [0x11,0x1b,0x15,0x15,0x11,0x11,0x11], "P": [0x1e,0x11,0x11,0x1e,0x10,0x10,0x10],
  "R": [0x1e,0x11,0x11,0x1e,0x14,0x12,0x11], "S": [0x0f,0x10,0x10,0x0e,0x01,0x01,0x1e],
  "T": [0x1f,0x04,0x04,0x04,0x04,0x04,0x04], "V": [0x11,0x11,0x11,0x11,0x11,0x0a,0x04],
  "a": [0x00,0x00,0x0e,0x01,0x0f,0x11,0x0f], "b": [0x10,0x10,0x1e,0x11,0x11,0x11,0x1e],
  "c": [0x00,0x00,0x0e,0x10,0x10,0x11,0x0e], "d": [0x01,0x01,0x0f,0x11,0x11,0x11,0x0f],
  "e": [0x00,0x00,0x0e,0x11,0x1f,0x10,0x0e], "g": [0x00,0x0f,0x11,0x11,0x0f,0x01,0x0e],
  "h": [0x10,0x10,0x1e,0x11,0x11,0x11,0x11], "i": [0x04,0x00,0x0c,0x04,0x04,0x04,0x0e],
  "k": [0x10,0x10,0x12,0x14,0x18,0x14,0x12], "l": [0x0c,0x04,0x04,0x04,0x04,0x04,0x0e],
  "m": [0x00,0x00,0x1a,0x15,0x15,0x11,0x11], "n": [0x00,0x00,0x1e,0x11,0x11,0x11,0x11],
  "o": [0x00,0x00,0x0e,0x11,0x11,0x11,0x0e], "p": [0x00,0x1e,0x11,0x11,0x1e,0x10,0x10],
  "r": [0x00,0x00,0x16,0x19,0x10,0x10,0x10], "s": [0x00,0x00,0x0f,0x10,0x0e,0x01,0x1e],
  "t": [0x08,0x08,0x1c,0x08,0x08,0x09,0x06], "u": [0x00,0x00,0x11,0x11,0x11,0x13,0x0d],
  "v": [0x00,0x00,0x11,0x11,0x11,0x0a,0x04], "y": [0x00,0x11,0x11,0x11,0x0f,0x01,0x0e],
  "z": [0x00,0x00,0x1f,0x02,0x04,0x08,0x1f], ".": [0x00,0x00,0x00,0x00,0x00,0x0c,0x0c],
  "-": [0x00,0x00,0x00,0x1f,0x00,0x00,0x00], "(": [0x02,0x04,0x08,0x08,0x08,0x04,0x02],
  ")": [0x08,0x04,0x02,0x02,0x02,0x04,0x08], ":": [0x00,0x0c,0x0c,0x00,0x0c,0x0c,0x00],
  "/": [0x01,0x02,0x02,0x04,0x08,0x08,0x10], " ": [0x00,0x00,0x00,0x00,0x00,0x00,0x00]
};

function drawText(rgbImg, imgW, imgH, x0, y0, str, color = [180, 190, 208], scale = 1) {
  let cx = x0;
  for (let idx = 0; idx < str.length; idx++) {
    const glyph = FONT_5X7[str[idx]] || FONT_5X7[" "];
    for (let gy = 0; gy < 7; gy++) {
      const rowBits = glyph[gy];
      for (let gx = 0; gx < 5; gx++) {
        if ((rowBits >> (4 - gx)) & 1) {
          for (let sy = 0; sy < scale; sy++) {
            for (let sx = 0; sx < scale; sx++) {
              const px = cx + gx * scale + sx;
              const py = y0 + gy * scale + sy;
              if (px >= 0 && px < imgW && py >= 0 && py < imgH) {
                const off = (py * imgW + px) * 3;
                rgbImg[off] = color[0];
                rgbImg[off + 1] = color[1];
                rgbImg[off + 2] = color[2];
              }
            }
          }
        }
      }
    }
    cx += 6 * scale;
  }
}

/**
 * Render an analysis object into a zero-dependency 24-bit RGB PNG Buffer.
 */
export function renderLagPng(analysis, opts = {}) {
  const width = opts.width ?? 880;
  const height = opts.height ?? 460;
  const scaleMode = opts.scale === "lin" ? "lin" : "log";
  const maxTauCap = opts.maxTauMs ?? analysis.maxTauMs;

  const padL = 96, padR = 24, padT = 26, padB = 42;
  const plotW = Math.max(100, width - padL - padR);
  const plotH = Math.max(100, height - padT - padB);

  const taus = scaleMode === "lin" && analysis.linTauMs ? analysis.linTauMs : analysis.logTauMs;
  const srcRgb = scaleMode === "lin" && analysis.linRgb ? analysis.linRgb : analysis.logRgb;
  let visRows = taus.length;
  for (let i = 0; i < taus.length; i++) {
    if (taus[i] > maxTauCap + 0.5) {
      visRows = Math.max(8, i);
      break;
    }
  }

  const canvas = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    canvas[i * 3] = 14;
    canvas[i * 3 + 1] = 17;
    canvas[i * 3 + 2] = 24;
  }

  // Bilinear upsampling of (nT x visRows) RGB tensor into plot rectangle
  const nT = analysis.nT;
  for (let py = 0; py < plotH; py++) {
    const rf = (1 - (py + 0.5) / plotH) * (visRows - 1);
    const r0 = Math.max(0, Math.min(visRows - 1, Math.floor(rf)));
    const r1 = Math.min(visRows - 1, r0 + 1);
    const fr = rf - r0;

    for (let px = 0; px < plotW; px++) {
      const tf = ((px + 0.5) / plotW) * (nT - 1);
      const t0 = Math.max(0, Math.min(nT - 1, Math.floor(tf)));
      const t1 = Math.min(nT - 1, t0 + 1);
      const ft = tf - t0;

      const i00 = (r0 * nT + t0) * 3, i01 = (r0 * nT + t1) * 3;
      const i10 = (r1 * nT + t0) * 3, i11 = (r1 * nT + t1) * 3;
      const dst = ((padT + py) * width + (padL + px)) * 3;

      for (let c = 0; c < 3; c++) {
        const v0 = srcRgb[i00 + c] * (1 - ft) + srcRgb[i01 + c] * ft;
        const v1 = srcRgb[i10 + c] * (1 - ft) + srcRgb[i11 + c] * ft;
        const norm = (v0 * (1 - fr) + v1 * fr) / 255;
        const floor = c === 0 ? 8 : (c === 1 ? 10 : 16);
        const gam = c === 1 ? 0.82 : 0.80;
        canvas[dst + c] = Math.min(255, Math.round(floor + (255 - floor) * Math.pow(Math.max(0, norm), gam)));
      }
    }
  }

  // Plot border & dashed anatomical tier guides (2.2 ms & 16 ms in log mode)
  for (let x = padL; x < padL + plotW; x++) {
    for (const y of [padT, padT + plotH - 1]) {
      const o = (y * width + x) * 3;
      canvas[o] = 75; canvas[o + 1] = 85; canvas[o + 2] = 105;
    }
  }
  for (let y = padT; y < padT + plotH; y++) {
    for (const x of [padL, padL + plotW - 1]) {
      const o = (y * width + x) * 3;
      canvas[o] = 75; canvas[o + 1] = 85; canvas[o + 2] = 105;
    }
  }

  if (scaleMode === "log") {
    const tMin = taus[0], tMax = taus[visRows - 1];
    for (const divTau of [2.2, 16.0]) {
      if (divTau > tMin * 1.1 && divTau < tMax * 0.92) {
        const frac = Math.log(divTau / tMin) / Math.log(tMax / tMin);
        const y = Math.round(padT + (1 - frac) * plotH);
        for (let x = padL + 2; x < padL + plotW - 2; x += 6) {
          for (let dx = 0; dx < 3 && x + dx < padL + plotW; dx++) {
            const o = (y * width + (x + dx)) * 3;
            canvas[o] = Math.min(255, canvas[o] + 75);
            canvas[o + 1] = Math.min(255, canvas[o + 1] + 80);
            canvas[o + 2] = Math.min(255, canvas[o + 2] + 90);
          }
        }
      }
    }

    const ticks = [
      [0.3, "0.3ms(3.3k)"],
      [0.6, "0.6ms(1.7k)"],
      [1.25, "1.25ms(800)"],
      [4.0, "4ms(250Hz)"],
      [8.3, "8.3ms(120Hz)"],
      [25, "25ms"],
      [80, "80ms"],
      [240, "240ms"],
      [600, "600ms"]
    ];
    let lastY = 9999;
    for (const [tv, lbl] of ticks) {
      if (tv < tMin * 0.98 || tv > tMax * 1.02) continue;
      const frac = Math.log(tv / tMin) / Math.log(tMax / tMin);
      const y = Math.round(padT + (1 - frac) * plotH);
      if (Math.abs(y - lastY) < 14) continue;
      drawText(canvas, width, height, Math.max(4, padL - lbl.length * 6 - 6), y - 3, lbl, [175, 188, 210], 1);
      lastY = y;
    }
  }

  // X-axis time ticks & header legend
  const maxT = analysis.tMs[analysis.nT - 1] || 100;
  const tStep = maxT > 2000 ? 500 : (maxT > 900 ? 200 : 100);
  for (let t = 0; t <= maxT; t += tStep) {
    const x = Math.round(padL + (t / maxT) * plotW);
    const s = t + "ms";
    drawText(canvas, width, height, Math.max(padL, Math.min(width - s.length * 6 - 4, x - s.length * 3)), padT + plotH + 8, s, [175, 188, 210], 1);
  }
  drawText(canvas, width, height, padL, 8, "R:Asym  G:LagMatch  B:Turb  F0:" + analysis.summary.medianF0Hz + "Hz", [215, 224, 238], 1);

  // Encode PNG scanlines (filter byte 0 per row)
  const rawScanlines = new Uint8Array(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 3);
    rawScanlines[rowStart] = 0;
    rawScanlines.set(canvas.subarray(y * width * 3, (y + 1) * width * 3), rowStart + 1);
  }

  const ihdr = new Uint8Array(13);
  const idv = new DataView(ihdr.buffer);
  idv.setUint32(0, width, false);
  idv.setUint32(4, height, false);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 2;  // truecolor RGB
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const cIhdr = makeChunk("IHDR", ihdr);
  const cIdat = makeChunk("IDAT", zlib.deflateSync(rawScanlines, { level: 6 }));
  const cIend = makeChunk("IEND", new Uint8Array(0));

  const out = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length);
  let off = 0;
  for (const part of [sig, cIhdr, cIdat, cIend]) {
    out.set(part, off);
    off += part.length;
  }
  return out;
}

/**
 * Render an analysis object into a standalone SVG string (for LLM / browser / Markdown embedding).
 */
export function renderLagSvg(analysis, opts = {}) {
  const scaleMode = opts.scale === "lin" ? "lin" : "log";
  const taus = scaleMode === "lin" && analysis.linTauMs ? analysis.linTauMs : analysis.logTauMs;
  const srcRgb = scaleMode === "lin" && analysis.linRgb ? analysis.linRgb : analysis.logRgb;
  const maxTauCap = opts.maxTauMs ?? analysis.maxTauMs;

  let visRows = taus.length;
  for (let i = 0; i < taus.length; i++) {
    if (taus[i] > maxTauCap + 0.5) { visRows = Math.max(8, i); break; }
  }

  const padL = 88, padR = 20, padT = 24, padB = 38;
  const plotW = 560, plotH = 300;
  const W = padL + plotW + padR, H = padT + plotH + padB;
  const cellW = (plotW / analysis.nT).toFixed(2);
  const cellH = (plotH / visRows).toFixed(2);

  const rects = [];
  for (let ri = 0; ri < visRows; ri++) {
    const y = (padT + ((visRows - 1 - ri) / visRows) * plotH).toFixed(2);
    for (let ti = 0; ti < analysis.nT; ti++) {
      const p = (ri * analysis.nT + ti) * 3;
      const r = srcRgb[p], g = srcRgb[p + 1], b = srcRgb[p + 2];
      if (r < 3 && g < 3 && b < 3) continue;
      const cr = Math.min(255, Math.round(9 + 246 * Math.pow(r / 255, 0.80)));
      const cg = Math.min(255, Math.round(12 + 243 * Math.pow(g / 255, 0.82)));
      const cb = Math.min(255, Math.round(18 + 237 * Math.pow(b / 255, 0.80)));
      const x = (padL + (ti / analysis.nT) * plotW).toFixed(2);
      rects.push(`<rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" fill="rgb(${cr},${cg},${cb})"/>`);
    }
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`,
    `<rect x="0" y="0" width="${W}" height="${H}" fill="#0e1118"/>`,
    `<rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#090c12" stroke="#4b5569" stroke-width="1"/>`,
    rects.join(""),
    `<text x="${padL}" y="16" fill="#d7e0ee" font-family="monospace" font-size="11">koe-rgb-lag | F0=${analysis.summary.medianF0Hz}Hz | Cavity=${analysis.summary.cavityMedianMs}ms(${analysis.summary.cavityEquivHz}Hz) | Core=${analysis.summary.glottalCoreAsym}</text>`,
    `<text x="${padL + plotW / 2}" y="${H - 8}" fill="#9fb0c7" font-family="sans-serif" font-size="11" text-anchor="middle">Time t (0 .. ${analysis.durationMs} ms)</text>`,
    `</svg>`
  ].join("\n");
}

export function formatTextReport(analysis, label = "input.wav") {
  const s = analysis.summary;
  const lines = [
    `=== koe-rgb-lag 3-Tier 1D Waveform Report (${label}) ===`,
    `Duration            : ${analysis.durationMs} ms (${analysis.nT} frames @ ${analysis.stepMs} ms step)`,
    `Tier 1 (0.25-2.2ms) : Cavity Skeleton Median = ${s.cavityMedianMs} ms (~${s.cavityEquivHz} Hz)`,
    `Tier 2 (2.2-16.0ms) : Fundamental F0 Median  = ${s.medianF0Hz} Hz (T0 = ${s.medianT0Ms} ms, span = ${s.f0SpanSemitones} st)`,
    `       RGB Voice    : Glottal Core Asym (R)  = ${s.glottalCoreAsym} | Voiced Breath Leak (B) = ${s.voicedBreathLeak}`,
    `       Consonants   : Turbulence Cols (B)    = ${(s.turbulenceRatio * 100).toFixed(1)}% | Stop Closures = ${s.closureGaps}`,
    `Tier 3 (110-720ms)  : Cross-Mora Recurrence P90 = ${s.macroRecurrenceP90} | Lung Drop = ${s.lungDropDb} dB`
  ];
  if (s.flags.length) {
    lines.push(`Diagnostics         :`);
    for (const fl of s.flags) lines.push(`  - [!] ${fl}`);
  } else {
    lines.push(`Diagnostics         : OK (no rigidity / symmetry / flat-wall flags triggered)`);
  }
  return lines.join("\n");
}
