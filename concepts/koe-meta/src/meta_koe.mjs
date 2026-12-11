/**
 * meta_koe.mjs — 自己記述型 .koe メタリゾルバ ("フォーマットではないフォーマット" Engine v0.6.0)
 * 100% clean-room pure JavaScript, zero dependencies, 0 KB external audio, ZERO eval().
 *
 * Philosophy:
 *   Only the physical acoustic framebuffer (.wav <=> KOE1: 52 Bytes / 10 ms = 5.2 KB/s) is fixed.
 *   Above KOE1, a .koe file defines for itself WHAT constitutes "voice" (@axes) and HOW its
 *   author's chosen vocal ontology reduces mathematically to the KOE1 bedrock (@reduce).
 *
 * Four Seamless Resolution Modes:
 *   1. Bedrock KOE1 (`Uint8Array` with "KOE1" magic, or `@bedrock: KOE1-BASE64` / `KOE1-HEX`)
 *      -> Zero-interpretation passthrough directly to the Voice Renderer (.wav <=> KOE1 <=> .wav).
 *   2. Self-Describing Spectral-Field .koe (`@axes` + `@reduce` defining `erb(f)` / `air(f)`)
 *      -> Evaluates 28 Cochlear ERB harmonic bands + 12 Air ERB bands directly from math equations.
 *   3. Self-Describing Symbolic / Prosodic / Musical .koe (`@axes` + `@reduce` mapping custom axes
 *      such as `nemuke`, `tere`, `distance_m`, `anger`, `V/H/Y/F`, or `midi` + `vowel` into
 *      Variable-dt Vector Keyframes -> Physiological Constraint Solver -> KOE1).
 *   4. Headerless Plain Text / KoeScript + Voice CSS
 *      -> Even a single word `"おはよう！"` with zero headers is valid .koe.
 */

import {
  KOE_MAGIC,
  KOE_VERSION,
  HEADER_BYTES,
  FRAME_BYTES,
  N_VOICED_ERB,
  N_LOW_PHASE,
  N_AIR_ERB,
  VOICED_HZ_GRID,
  AIR_HZ_GRID,
  parseKoeBytes,
  encodeWavToKoe,
  renderKoeToWav
} from './koe_codec.mjs';

import { compileExpr } from './expr_eval.mjs';
import { DEFAULT_VOICE_STYLE, parseVoiceCss, resolveCascadedStyle } from './voice_css.mjs';
import { compileKoeScript } from './koe_script.mjs';
import {
  solvePhysiologyConstraints,
  resolveKeyframesToKoe,
  resolveKoeScript
} from './koe_resolver.mjs';

const DB_FLOOR = -95.0;
const DB_STEP = 0.5;

const TEXT_AXIS_NAMES = new Set([
  'kana', 'text', 'script', 'dialogue', 'utterance', 'lyric', 'lyrics',
  'vowel', 'v', 'tail', 'voice', 'curve', 'class'
]);

const VOWEL_FORMANTS = Object.freeze({
  a: [780, 1260, 2750],
  i: [295, 2280, 3080],
  u: [335, 1350, 2540],
  e: [520, 1940, 2700],
  o: [475, 870, 2660],
  N: [280, 1020, 2480],
  _: [500, 1500, 2500]
});

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function dbToQ(db) {
  return clamp(Math.round((db - DB_FLOOR) / DB_STEP), 0, 255);
}

function wrapPi(a) {
  let x = (a + Math.PI) % (2.0 * Math.PI);
  if (x < 0) x += 2.0 * Math.PI;
  return x - Math.PI;
}

function packKoe1(sr, totalSamples, hop, frames) {
  const nFrames = frames.length;
  const out = new Uint8Array(HEADER_BYTES + nFrames * FRAME_BYTES);
  const dv = new DataView(out.buffer);
  for (let i = 0; i < 4; i++) out[i] = KOE_MAGIC.charCodeAt(i);
  dv.setUint16(4, KOE_VERSION, true);
  dv.setUint32(6, sr, true);
  dv.setUint32(10, totalSamples, true);
  dv.setUint16(14, hop, true);

  let off = HEADER_BYTES;
  for (let k = 0; k < nFrames; k++) {
    const fr = frames[k];
    const f0Int = fr.f0 > 0 ? clamp(Math.round(fr.f0 * 32.0), 0, 65535) : 0;
    dv.setUint16(off, f0Int, true); off += 2;
    out[off++] = clamp(Math.round(fr.attackTilt * 255.0), 0, 255);
    out[off++] = clamp(Math.round(fr.shimmer * 255.0), 0, 255);
    for (let b = 0; b < N_VOICED_ERB; b++) out[off++] = dbToQ(fr.voicedDb[b]);
    for (let m = 0; m < N_LOW_PHASE; m++) {
      out[off++] = Math.round(((wrapPi(fr.lowPhase[m]) + Math.PI) / (2.0 * Math.PI)) * 256.0) & 255;
    }
    for (let b = 0; b < N_AIR_ERB; b++) out[off++] = dbToQ(fr.airBinDb[b]);
  }
  return out;
}

function uint8ToBase64(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToUint8(b64) {
  const clean = b64.replace(/\s+/g, '');
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function hexToUint8(hex) {
  const clean = hex.replace(/[^0-9a-fA-F]/g, '');
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Serialize binary KOE1 bytes into a portable ASCII self-describing bedrock .koe document
 */
export function serializeKoe1ToText(koeBytes, label = 'KOE1 Physical Bedrock Stream') {
  const meta = parseKoeBytes(koeBytes);
  const b64 = uint8ToBase64(koeBytes);
  const lines = [];
  for (let i = 0; i < b64.length; i += 76) lines.push(b64.slice(i, i + 76));
  const durSec = (meta.totalSamples / meta.sr).toFixed(2);
  return [
    `// ${label}`,
    `// Fixed Bedrock Contract: KOE1 (${meta.nFrames} frames, ${durSec}s @ ${meta.sr}Hz, ${koeBytes.byteLength} Bytes)`,
    `@ontology: koe1-bedrock`,
    `@bedrock: KOE1-BASE64`,
    ...lines
  ].join('\n');
}

function parseNumericWithUnit(str) {
  const m = String(str).trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+))(?:([a-zA-Z%]+))?$/);
  if (!m) return null;
  let val = parseFloat(m[1]);
  const unit = (m[2] || '').toLowerCase();
  if (unit === 'khz') val *= 1000.0;
  else if (unit === 's') val *= 1000.0;
  else if (unit === '%') val *= 0.01;
  return { val, unit: m[2] || '' };
}

function inferAxisBounds(name, defVal, unit) {
  const low = name.toLowerCase();
  const u = (unit || '').toLowerCase();
  if (u === 'hz' || low === 'f0' || low === 'pitch') return [0, Math.max(500, Math.round(defVal * 2.2)), 1];
  if (low === 'f1') return [180, 1250, 5];
  if (low === 'f2') return [450, 3400, 10];
  if (low === 'f3') return [1600, 4400, 10];
  if (u === 'ms' || low === 'dt' || low === 'mora') return [20, Math.max(600, Math.round(defVal * 3)), 5];
  if (low === 'midi' || low === 'note') return [36, 96, 1];
  if (u === 'erb' || low.includes('tract')) return [-2.5, 2.8, 0.02];
  if (u === 'st' || low.includes('semi') || low.includes('shift')) return [-12, 12, 0.1];
  if (u === 'db' || low === 'gain' || low === 'silk' || low === 'hari') return [-12, 16, 0.2];
  if (low.includes('dist')) return [0.2, Math.max(15, defVal * 4), 0.1];
  if (defVal >= 0 && defVal <= 1.0) return [0.0, 1.0, 0.01];
  if (defVal < 0) {
    const span = Math.max(1.0, Math.abs(defVal) * 2.5);
    return [Math.round((defVal - span) * 100) / 100, Math.round((defVal + span) * 100) / 100, 0.05];
  }
  return [0, Math.max(2.0, Math.round(defVal * 2.5 * 100) / 100), Math.max(0.01, Math.round((defVal / 50) * 100) / 100)];
}

function parseAxesDeclaration(axesLine) {
  // Split top-level comma-separated axis specs (respecting [min..max])
  const parts = [];
  let cur = '';
  let bracket = 0;
  for (const ch of axesLine) {
    if (ch === '[') bracket++;
    else if (ch === ']') bracket = Math.max(0, bracket - 1);
    if (ch === ',' && bracket === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());

  const axes = [];
  for (const raw of parts) {
    // Format: name [= defaultVal] [[min..max]]
    const m = raw.match(/^([a-zA-Z_\u3040-\u30ff\u4e00-\u9faf][a-zA-Z0-9_\u3040-\u30ff\u4e00-\u9faf]*)(?:\s*=\s*([^\[]+))?(?:\[\s*([+-]?(?:\d+\.?\d*|\.\d+))[a-zA-Z]*\s*\.\.\s*([+-]?(?:\d+\.?\d*|\.\d+))[a-zA-Z]*\s*\])?$/);
    if (!m) continue;
    const name = m[1].trim();
    const defRaw = m[2] !== undefined ? m[2].trim() : null;
    const minRaw = m[3] !== undefined ? parseFloat(m[3]) : null;
    const maxRaw = m[4] !== undefined ? parseFloat(m[4]) : null;

    const numParsed = defRaw !== null ? parseNumericWithUnit(defRaw) : null;
    const isExplicitText =
      (TEXT_AXIS_NAMES.has(name) && !(name === 'V')) ||
      (defRaw !== null && numParsed === null);

    if (isExplicitText) {
      const cleanDef = defRaw ? defRaw.replace(/^["']|["']$/g, '') : (name === 'vowel' ? 'a' : '');
      axes.push({
        name,
        isText: true,
        defaultVal: cleanDef,
        unit: '',
        min: 0,
        max: 0,
        step: 0
      });
    } else {
      const defVal = numParsed ? numParsed.val : 0.0;
      const unit = numParsed ? numParsed.unit : '';
      const [infMin, infMax, infStep] = inferAxisBounds(name, defVal, unit);
      const min = minRaw !== null ? minRaw : infMin;
      const max = maxRaw !== null ? maxRaw : infMax;
      const span = Math.max(1e-6, max - min);
      const step = span <= 2.5 ? 0.01 : span <= 30 ? 0.1 : span <= 300 ? 1 : 5;
      axes.push({
        name,
        isText: false,
        defaultVal: defVal,
        unit,
        min,
        max,
        step: minRaw !== null ? step : infStep
      });
    }
  }
  return axes;
}

function stripCommentsPreserveLines(src) {
  // Remove /* ... */ block comments, then strip // comments outside quotes
  const noBlocks = src.replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, ' '));
  return noBlocks
    .split('\n')
    .map(line => {
      let inQ = null;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if ((c === '"' || c === '\'') && line[i - 1] !== '\\') {
          if (inQ === c) inQ = null;
          else if (!inQ) inQ = c;
        } else if (!inQ && c === '/' && line[i + 1] === '/') {
          return line.slice(0, i);
        }
      }
      return line;
    })
    .join('\n');
}

function extractBalancedBlock(text, headerRegex) {
  const m = text.match(headerRegex);
  if (!m) return { blockBody: null, rest: text };
  const startIdx = m.index;
  const openBraceIdx = startIdx + m[0].length - 1;
  let depth = 0;
  let endIdx = text.length;
  for (let i = openBraceIdx; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') {
      depth--;
      if (depth === 0) {
        endIdx = i + 1;
        break;
      }
    }
  }
  const blockBody = text.slice(openBraceIdx + 1, Math.max(openBraceIdx + 1, endIdx - 1));
  const rest = text.slice(0, startIdx) + '\n' + text.slice(endIdx);
  return { blockBody, rest };
}

function parseReduceStatements(blockBody) {
  if (!blockBody) return { statements: [], hasErbField: false, hasAirField: false };
  // Split statements by ';' or newline when parentheses are balanced!
  const rawStmts = [];
  let cur = '';
  let parenDepth = 0;
  for (let i = 0; i < blockBody.length; i++) {
    const ch = blockBody[i];
    if (ch === '(') parenDepth++;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);

    if (ch === ';' && parenDepth === 0) {
      if (cur.trim()) rawStmts.push(cur.trim());
      cur = '';
    } else if (ch === '\n' && parenDepth === 0) {
      // Check if next non-whitespace line starts with a binary continuation operator (+, -, *, /, ?, :)
      const restTrim = blockBody.slice(i + 1).match(/^\s*([+\-*/?:]|&&|\|\|)/);
      // Note: allow unary +/- only if current buffer already has '=' and next line isn't `ident =`
      const nextAssign = blockBody.slice(i + 1).match(/^\s*[a-zA-Z_][a-zA-Z0-9_]*(?:\s*\(\s*[a-zA-Z_][a-zA-Z0-9_]*\s*\))?\s*=(?!=)/);
      if (restTrim && !nextAssign && cur.includes('=')) {
        cur += ' ';
      } else {
        if (cur.trim()) rawStmts.push(cur.trim());
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) rawStmts.push(cur.trim());

  const statements = [];
  let hasErbField = false;
  let hasAirField = false;

  for (const st of rawStmts) {
    // Match `erb(f) = expr` or `lhs = expr`
    const mFn = st.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*\(\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\)\s*=(?!=)\s*([\s\S]+)$/);
    if (mFn) {
      const fnName = mFn[1].trim();
      const paramName = mFn[2].trim();
      const rhs = mFn[3].trim();
      if (fnName === 'erb') hasErbField = true;
      if (fnName === 'air') hasAirField = true;
      statements.push({
        kind: 'func',
        name: fnName,
        param: paramName,
        exprText: rhs,
        evalFn: compileExpr(rhs)
      });
      continue;
    }
    const mScalar = st.match(/^([a-zA-Z_][a-zA-Z0-9_-]*)\s*=(?!=)\s*([\s\S]+)$/);
    if (mScalar) {
      const lhs = mScalar[1].trim().replace(/-/g, '_');
      const rhs = mScalar[2].trim();
      statements.push({
        kind: 'scalar',
        name: lhs,
        exprText: rhs,
        evalFn: compileExpr(rhs)
      });
    }
  }

  return { statements, hasErbField, hasAirField };
}

function splitDataRow(line, axes) {
  // Smart CSV splitter respecting quotes "...", parentheses (...), brackets [...], braces {...}
  // AND if the final axis in `axes` is a text axis (like `kana`), stop splitting once we reach the final column!
  const lastIsText = axes.length > 0 && axes[axes.length - 1].isText && axes[axes.length - 1].name !== 'vowel';
  const maxSplits = lastIsText ? axes.length - 1 : Infinity;

  const cols = [];
  let cur = '';
  let inQ = null;
  let pDepth = 0, bDepth = 0, cDepth = 0;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (cols.length >= maxSplits) {
      cur += line.slice(i);
      break;
    }
    if ((ch === '"' || ch === '\'') && line[i - 1] !== '\\') {
      if (inQ === ch) inQ = null;
      else if (!inQ) inQ = ch;
      cur += ch;
      continue;
    }
    if (!inQ) {
      if (ch === '(') pDepth++;
      else if (ch === ')') pDepth = Math.max(0, pDepth - 1);
      else if (ch === '[') bDepth++;
      else if (ch === ']') bDepth = Math.max(0, bDepth - 1);
      else if (ch === '{') cDepth++;
      else if (ch === '}') cDepth = Math.max(0, cDepth - 1);

      if (ch === ',' && pDepth === 0 && bDepth === 0 && cDepth === 0) {
        cols.push(cur.trim());
        cur = '';
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim() || cols.length > 0) cols.push(cur.trim());
  return cols;
}

/**
 * Inspect any .koe input (Uint8Array or string) and return its detected schema & custom axes
 * so UI / CLI tools can auto-generate interactive controls for the author's ontology!
 */
export function inspectMetaKoeSchema(koeInput) {
  // 1. Binary KOE1 check
  if (koeInput instanceof Uint8Array || (typeof ArrayBuffer !== 'undefined' && koeInput instanceof ArrayBuffer)) {
    const bytes = koeInput instanceof Uint8Array ? koeInput : new Uint8Array(koeInput);
    const meta = parseKoeBytes(bytes);
    return {
      mode: 'bedrock-koe1',
      ontology: 'koe1-bedrock',
      voiceId: null,
      solverEnabled: false,
      glideRatio: 0,
      axes: [],
      numericAxes: [],
      hasErbField: false,
      hasAirField: false,
      reduceStatements: [],
      rowCount: meta.nFrames,
      koeBytes: bytes
    };
  }

  const rawText = String(koeInput || '');
  const stripped = stripCommentsPreserveLines(rawText);

  // 1b. ASCII-armored @bedrock: KOE1-BASE64 / KOE1-HEX
  const mBedrock = stripped.match(/@bedrock\s*:\s*(KOE1-BASE64|KOE1-HEX)\s*([\s\S]*)$/i);
  if (mBedrock) {
    const fmt = mBedrock[1].toUpperCase();
    const payloadLines = mBedrock[2]
      .split('\n')
      .map(l => l.trim())
      .filter(l => l && !l.startsWith('@'));
    const bytes = fmt === 'KOE1-HEX'
      ? hexToUint8(payloadLines.join(''))
      : base64ToUint8(payloadLines.join(''));
    const meta = parseKoeBytes(bytes);
    return {
      mode: 'bedrock-koe1',
      ontology: 'koe1-bedrock',
      voiceId: null,
      solverEnabled: false,
      glideRatio: 0,
      axes: [],
      numericAxes: [],
      hasErbField: false,
      hasAirField: false,
      reduceStatements: [],
      rowCount: meta.nFrames,
      koeBytes: bytes
    };
  }

  // Extract inline @voice / .class CSS blocks if present
  const inlineCssBlocks = [];
  const withoutVoiceCss = stripped.replace(
    /(?:@voice\s+[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+)\s*\{[^}]*\}/g,
    block => {
      inlineCssBlocks.push(block);
      return '';
    }
  );

  // Check if `@axes:` is declared
  const mAxes = withoutVoiceCss.match(/^\s*@axes\s*:\s*(.+)$/m);
  if (!mAxes) {
    // Mode 4: Headerless Plain Text / KoeScript + Voice CSS
    return {
      mode: 'koescript',
      ontology: 'koescript-default',
      voiceId: 'hikari',
      solverEnabled: true,
      glideRatio: 0.4,
      axes: [],
      numericAxes: [],
      hasErbField: false,
      hasAirField: false,
      reduceStatements: [],
      inlineCssText: inlineCssBlocks.join('\n'),
      rawText
    };
  }

  const axes = parseAxesDeclaration(mAxes[1]);
  const { blockBody: reduceBody, rest: afterReduce } = extractBalancedBlock(
    withoutVoiceCss,
    /@reduce\s*\{/
  );
  const { statements: reduceStatements, hasErbField, hasAirField } = parseReduceStatements(reduceBody);

  // Parse headers (@ontology, @voice, @solver, @glide, @let) & data rows
  let ontology = hasErbField ? 'custom-spectral-field' : 'custom-symbolic-axes';
  let voiceId = 'hikari';
  let solverEnabled = true;
  let glideRatio = 0.42;
  const lets = [];
  const dataLines = [];

  for (const rawLine of afterReduce.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const mOnt = line.match(/^@ontology\s*:\s*(.+)$/i);
    if (mOnt) { ontology = mOnt[1].trim(); continue; }
    const mVoice = line.match(/^@voice\s*:\s*([a-zA-Z0-9_-]+)$/i);
    if (mVoice) { voiceId = mVoice[1].trim(); continue; }
    const mSolver = line.match(/^@solver\s*:\s*(on|off|true|false)$/i);
    if (mSolver) { solverEnabled = /^(on|true)$/i.test(mSolver[1]); continue; }
    const mGlide = line.match(/^@glide\s*:\s*([0-9.]+)$/i);
    if (mGlide) { glideRatio = clamp(parseFloat(mGlide[1]), 0.0, 1.0); continue; }
    const mLet = line.match(/^@let\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+)$/);
    if (mLet) {
      lets.push({ name: mLet[1].trim(), exprText: mLet[2].trim(), evalFn: compileExpr(mLet[2].trim()) });
      continue;
    }
    if (line.startsWith('@axes')) continue;
    dataLines.push(line);
  }

  // Parse each data row against `axes`
  const rows = [];
  for (const line of dataLines) {
    const cols = splitDataRow(line, axes);
    if (cols.length === 0) continue;
    const rowObj = { _explicit: {} };
    for (const ax of axes) {
      rowObj[ax.name] = ax.defaultVal;
      rowObj._explicit[ax.name] = false;
    }

    // Support both positional columns and `key=val` named columns!
    let posIdx = 0;
    for (const col of cols) {
      const kvMatch = col.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+)$/);
      if (kvMatch && axes.some(a => a.name === kvMatch[1])) {
        const k = kvMatch[1];
        const vStr = kvMatch[2].trim();
        const ax = axes.find(a => a.name === k);
        applyCellToRow(rowObj, ax, vStr);
      } else if (posIdx < axes.length) {
        const ax = axes[posIdx++];
        applyCellToRow(rowObj, ax, col);
      }
    }
    rows.push(rowObj);
  }

  // If no explicit data rows were written, synthesize 1 row from `@axes` defaults so single-card `.koe` works!
  if (rows.length === 0) {
    const single = { _explicit: {} };
    for (const ax of axes) {
      single[ax.name] = ax.defaultVal;
      single._explicit[ax.name] = false;
    }
    rows.push(single);
  }

  const mode = hasErbField ? 'meta-spectral' : 'meta-symbolic';
  return {
    mode,
    ontology,
    voiceId,
    solverEnabled,
    glideRatio,
    axes,
    numericAxes: axes.filter(a => !a.isText),
    lets,
    reduceStatements,
    hasErbField,
    hasAirField,
    rows,
    rowCount: rows.length,
    inlineCssText: inlineCssBlocks.join('\n')
  };
}

function applyCellToRow(rowObj, ax, rawCell) {
  const s = rawCell.trim();
  if (!s || s === '*') {
    rowObj[ax.name] = ax.defaultVal;
    rowObj._explicit[ax.name] = false;
    return;
  }
  if (ax.isText) {
    rowObj[ax.name] = s.replace(/^["']|["']$/g, '');
    rowObj._explicit[ax.name] = true;
  } else {
    const num = parseNumericWithUnit(s);
    if (num !== null) {
      rowObj[ax.name] = num.val;
      rowObj._explicit[ax.name] = true;
    }
  }
}

function buildEffectiveRowValues(schema, rowObj, rowIndex, totalRows, opts = {}) {
  const overrides = opts.axisOverrides || {};
  const axisMode = opts.axisMode || 'delta'; // 'delta' | 'override'
  const values = {};

  for (const ax of schema.axes) {
    if (ax.isText) {
      values[ax.name] = overrides[ax.name] !== undefined ? String(overrides[ax.name]) : rowObj[ax.name];
    } else {
      const baseVal = rowObj[ax.name];
      if (overrides[ax.name] !== undefined && Number.isFinite(overrides[ax.name])) {
        const sliderVal = Number(overrides[ax.name]);
        if (axisMode === 'override' || !rowObj._explicit[ax.name]) {
          values[ax.name] = sliderVal;
        } else {
          const delta = sliderVal - ax.defaultVal;
          values[ax.name] = clamp(baseVal + delta, ax.min, ax.max);
        }
      } else {
        values[ax.name] = baseVal;
      }
    }
  }

  // Populate vowel convenience variables if a `vowel` axis exists
  const vKey = String(values.vowel || values.v || 'a').trim();
  const fmts = VOWEL_FORMANTS[vKey] || VOWEL_FORMANTS.a;
  values.vF1 = fmts[0];
  values.vF2 = fmts[1];
  values.vF3 = fmts[2];
  values.is_a = vKey === 'a' ? 1 : 0;
  values.is_i = vKey === 'i' ? 1 : 0;
  values.is_u = vKey === 'u' ? 1 : 0;
  values.is_e = vKey === 'e' ? 1 : 0;
  values.is_o = vKey === 'o' ? 1 : 0;
  values.is_N = vKey === 'N' ? 1 : 0;
  values.is_sil = (vKey === '_' || vKey === 'sil') ? 1 : 0;

  values.row = rowIndex;
  values.rows = totalRows;
  values.u = totalRows > 1 ? rowIndex / (totalRows - 1) : 0.0;
  return values;
}

function evaluateScalarReduce(schema, baseEnv) {
  const env = { ...baseEnv };
  for (const l of (schema.lets || [])) {
    env[l.name] = l.evalFn(env);
  }
  let erbStmt = null;
  let airStmt = null;
  for (const st of schema.reduceStatements) {
    if (st.kind === 'scalar') {
      env[st.name] = st.evalFn(env);
    } else if (st.kind === 'func') {
      if (st.name === 'erb') erbStmt = st;
      else if (st.name === 'air') airStmt = st;
    }
  }
  return { env, erbStmt, airStmt };
}

/**
 * Mode 2: Direct Spectral-Field Rasterizer (`erb(f)` / `air(f)` -> 52 B / 10ms KOE1)
 */
function resolveSpectralFieldMetaKoe(schema, opts = {}) {
  const sr = 24000;
  const hop = 240; // 10 ms
  const nRows = schema.rows.length;
  const effRows = schema.rows.map((r, idx) => buildEffectiveRowValues(schema, r, idx, nRows, opts));

  // Evaluate scalar reduce once per row for trace & dt calculation
  const traceRows = [];
  const rowDursMs = [];
  for (let i = 0; i < nRows; i++) {
    const { env } = evaluateScalarReduce(schema, effRows[i]);
    const dtMs = clamp(env.dt ?? env.mora ?? 180.0, 10.0, 5000.0);
    rowDursMs.push(dtMs);
    traceRows.push({
      rowIndex: i,
      dtMs: Math.round(dtMs * 10) / 10,
      f0Hz: Math.round((env.f0 ?? env.pitch ?? 180) * 10) / 10,
      inputs: { ...effRows[i] },
      reduced: {
        f0: Math.round((env.f0 ?? env.pitch ?? 180) * 10) / 10,
        voicing: Math.round((env.voicing ?? 1.0) * 100) / 100,
        breath: Math.round((env.breath ?? 0.1) * 100) / 100,
        shimmer: Math.round((env.shimmer ?? 0.04) * 1000) / 1000
      }
    });
  }

  const leadMs = 30.0;
  const tailMs = 45.0;
  const activeMs = rowDursMs.reduce((a, b) => a + b, 0);
  const totalDurationMs = leadMs + activeMs + tailMs;
  const nFrames = Math.max(4, Math.ceil(totalDurationMs / 10.0));

  // Build cumulative row start times
  const rowStarts = new Float64Array(nRows + 1);
  rowStarts[0] = leadMs;
  for (let i = 0; i < nRows; i++) rowStarts[i + 1] = rowStarts[i] + rowDursMs[i];

  const rawFrames = new Array(nFrames);
  const numericAxisNames = schema.numericAxes.map(a => a.name);

  for (let k = 0; k < nFrames; k++) {
    const tCenterMs = (k + 0.5) * 10.0;
    if (tCenterMs < leadMs || tCenterMs >= leadMs + activeMs + tailMs - 5.0) {
      rawFrames[k] = {
        f0: 0,
        attackTilt: 0.5,
        shimmer: 0.03,
        voicedDb: new Float64Array(N_VOICED_ERB).fill(DB_FLOOR),
        lowPhase: new Float64Array(N_LOW_PHASE),
        airBinDb: new Float64Array(N_AIR_ERB).fill(DB_FLOOR)
      };
      continue;
    }

    // Release envelope over tailMs
    let releaseDb = 0.0;
    let clampedT = tCenterMs;
    if (tCenterMs > leadMs + activeMs) {
      const relU = clamp((tCenterMs - (leadMs + activeMs)) / tailMs, 0.0, 1.0);
      releaseDb = -36.0 * relU * relU;
      clampedT = leadMs + activeMs - 0.01;
    }
    // Gentle 18ms onset fade-in on first frame
    if (tCenterMs - leadMs < 18.0) {
      const onU = clamp((tCenterMs - leadMs) / 18.0, 0.0, 1.0);
      releaseDb += -20.0 * (1.0 - onU) * (1.0 - onU);
    }

    // Locate active row index
    let rIdx = nRows - 1;
    for (let i = 0; i < nRows; i++) {
      if (clampedT >= rowStarts[i] && clampedT < rowStarts[i + 1]) {
        rIdx = i;
        break;
      }
    }

    const localU = clamp((clampedT - rowStarts[rIdx]) / Math.max(1.0, rowDursMs[rIdx]), 0.0, 1.0);
    // Nucleus + smooth coarticulatory glide into next row during final `glideRatio` fraction of row
    let blend = 0.0;
    if (rIdx < nRows - 1 && schema.glideRatio > 1e-4) {
      const gStart = 1.0 - schema.glideRatio;
      if (localU > gStart) {
        const gu = (localU - gStart) / schema.glideRatio;
        blend = gu * gu * (3.0 - 2.0 * gu);
      }
    }

    const interpEnv = { ...effRows[rIdx] };
    if (blend > 0.0 && rIdx < nRows - 1) {
      const nextRow = effRows[rIdx + 1];
      for (const name of numericAxisNames) {
        interpEnv[name] = effRows[rIdx][name] * (1.0 - blend) + nextRow[name] * blend;
      }
      interpEnv.vF1 = effRows[rIdx].vF1 * (1.0 - blend) + nextRow.vF1 * blend;
      interpEnv.vF2 = effRows[rIdx].vF2 * (1.0 - blend) + nextRow.vF2 * blend;
      interpEnv.vF3 = effRows[rIdx].vF3 * (1.0 - blend) + nextRow.vF3 * blend;
    }
    interpEnv.u = localU;
    interpEnv.t = (tCenterMs - leadMs) * 0.001;

    const { env, erbStmt, airStmt } = evaluateScalarReduce(schema, interpEnv);

    let f0 = env.f0 ?? env.pitch ?? 180.0;
    const vibDepth = env.vibDepth ?? env.vib_depth ?? 0.0;
    const vibRate = env.vibRate ?? env.vib_rate ?? 5.4;
    if (f0 > 40.0 && vibDepth > 0.001) {
      const semi = vibDepth * Math.sin(2.0 * Math.PI * vibRate * interpEnv.t);
      f0 *= Math.pow(2.0, semi / 12.0);
    }
    // Subtle natural micro-tremor so sustained formants breathe alive
    if (f0 > 40.0) {
      const microSemi = 0.045 * Math.sin(2.0 * Math.PI * 4.7 * interpEnv.t) + 0.025 * Math.sin(2.0 * Math.PI * 11.3 * interpEnv.t);
      f0 *= Math.pow(2.0, microSemi / 12.0);
    }

    const voicing = clamp(env.voicing ?? (f0 >= 40.0 ? 0.96 : 0.0), 0.0, 1.0);
    const isVoiced = voicing > 0.04 && f0 >= 40.0;
    if (!isVoiced) f0 = 0.0;
    else f0 = clamp(f0, 52.0, 880.0);

    const gainOffset = (env.gain ?? 0.0) + releaseDb;
    const voicedDb = new Float64Array(N_VOICED_ERB);
    if (isVoiced && erbStmt) {
      const vAtten = 20.0 * Math.log10(Math.max(0.08, voicing));
      for (let b = 0; b < N_VOICED_ERB; b++) {
        env[erbStmt.param] = VOICED_HZ_GRID[b];
        const val = erbStmt.evalFn(env) + gainOffset + vAtten;
        voicedDb[b] = clamp(val, DB_FLOOR, 26.0);
      }
    } else {
      voicedDb.fill(DB_FLOOR);
    }

    const airBinDb = new Float64Array(N_AIR_ERB);
    if (airStmt) {
      for (let b = 0; b < N_AIR_ERB; b++) {
        env[airStmt.param] = AIR_HZ_GRID[b];
        const val = airStmt.evalFn(env) + gainOffset;
        airBinDb[b] = clamp(val, DB_FLOOR, 18.0);
      }
    } else {
      const breathAmt = clamp(env.breath ?? (1.0 - voicing) * 0.4 + 0.08, 0.0, 1.0);
      const baseAir = -58.0 + 16.0 * Math.log10(Math.max(0.01, breathAmt) / 0.10) + gainOffset;
      for (let b = 0; b < N_AIR_ERB; b++) {
        airBinDb[b] = clamp(baseAir + (b >= 6 ? 3.5 : 0.0), DB_FLOOR, 16.0);
      }
    }

    const tractHint = clamp((env.tract ?? 0.5) / 1.8, -1.0, 1.0);
    const lowPhase = new Float64Array(N_LOW_PHASE);
    for (let m = 0; m < N_LOW_PHASE; m++) {
      lowPhase[m] = wrapPi(-0.5 * Math.PI - 0.16 * tractHint * Math.atan((m + 1) * 0.55));
    }

    rawFrames[k] = {
      f0,
      attackTilt: clamp(env.attackTilt ?? env.attack_tilt ?? 0.50, 0.05, 0.95),
      shimmer: clamp(env.shimmer ?? 0.038, 0.0, 0.55),
      voicedDb,
      lowPhase,
      airBinDb
    };
  }

  const rawKoe = packKoe1(sr, nFrames * hop, hop, rawFrames);
  const useSolver = opts.enableSolver !== undefined ? opts.enableSolver : schema.solverEnabled;
  const solved = solvePhysiologyConstraints(rawKoe, {
    enableSolver: useSolver,
    defaultHariDb: 8.0
  });

  return {
    mode: 'meta-spectral',
    ontology: schema.ontology,
    schema,
    koeBytes: solved.koeBytes,
    keyframes: [],
    traceRows,
    totalDurationMs: Math.round(totalDurationMs),
    report: solved.report
  };
}

/**
 * Mode 3: Symbolic / Prosodic / Musical Ontology Reducer (`@axes` + `@reduce` -> Keyframes -> KOE1)
 */
function resolveSymbolicMetaKoe(schema, opts = {}) {
  const extCss = (opts.voiceCssText || '') + '\n' + (schema.inlineCssText || '');
  const sheet = parseVoiceCss(extCss, true);
  const baseVoiceId = opts.defaultVoiceId || schema.voiceId || 'hikari';
  const baseStyle = resolveCascadedStyle(sheet, baseVoiceId, [], []);

  const nRows = schema.rows.length;
  const effRows = schema.rows.map((r, idx) => buildEffectiveRowValues(schema, r, idx, nRows, opts));

  // Identify primary text/utterance axis vs note/vowel axis
  const textAxis = schema.axes.find(a =>
    ['kana', 'text', 'script', 'dialogue', 'utterance', 'lyric', 'lyrics'].includes(a.name)
  );
  const vowelAxis = schema.axes.find(a => a.name === 'vowel' || a.name === 'v');

  const allKeyframes = [];
  // 35ms clean lead-in silence
  allKeyframes.push({
    dtMs: 35.0,
    kind: 'silence',
    vowelStart: 'a',
    vowelEnd: 'a',
    airKey: null,
    f0StartHz: 0,
    f0EndHz: 0,
    gainDb: -92.0,
    voicing: 0.0,
    air: 0.0,
    tractErb: baseStyle.tractErb,
    silkDb: baseStyle.silkDb,
    shimmer: baseStyle.shimmer,
    hariDb: baseStyle.hariDb,
    vibRateHz: 0,
    vibDepthSemi: 0,
    curve: 'step',
    sourceLabel: 'lead'
  });

  const traceRows = [];

  // Pre-evaluate all rows so musical vowel/note rows can coarticulate smoothly into row[i+1]!
  const evaluatedRows = effRows.map((rowValues, idx) => {
    // Seed environment with baseStyle defaults so `@reduce` can reference or omit any property!
    const seedEnv = {
      pitch: baseStyle.pitchHz,
      f0: baseStyle.pitchHz,
      tract: baseStyle.tractErb,
      voicing: baseStyle.voicing,
      silk: baseStyle.silkDb,
      breath: baseStyle.breath,
      shimmer: baseStyle.shimmer,
      mora: baseStyle.moraMs,
      pause_comma: baseStyle.pauseCommaMs,
      pause_period: baseStyle.pausePeriodMs,
      swing: baseStyle.swingSemi,
      hari: baseStyle.hariDb,
      vibRate: baseStyle.vibRateHz,
      vibDepth: baseStyle.vibDepthSemi,
      gain: baseStyle.gainDb,
      ...rowValues
    };
    const { env } = evaluateScalarReduce(schema, seedEnv);
    return { rowValues, env, idx };
  });

  const assignedScalars = new Set(
    schema.reduceStatements.filter(st => st.kind === 'scalar').map(st => st.name)
  );

  for (let i = 0; i < evaluatedRows.length; i++) {
    const { rowValues, env } = evaluatedRows[i];
    const rawPitch = assignedScalars.has('pitch')
      ? env.pitch
      : assignedScalars.has('f0')
        ? env.f0
        : (rowValues.f0 ?? rowValues.pitch ?? baseStyle.pitchHz);
    const rawMora = assignedScalars.has('mora')
      ? env.mora
      : assignedScalars.has('dt')
        ? env.dt
        : (rowValues.dt ?? rowValues.mora ?? baseStyle.moraMs);
    const pitchHz = clamp(rawPitch, 58.0, 780.0);
    const tractErb = clamp(env.tract ?? baseStyle.tractErb, -2.5, 2.8);
    const voicing = clamp(env.voicing ?? baseStyle.voicing, 0.0, 1.0);
    const silkDb = clamp(env.silk ?? baseStyle.silkDb, -12.0, 16.0);
    const breath = clamp(env.breath ?? baseStyle.breath, 0.0, 1.0);
    const shimmer = clamp(env.shimmer ?? baseStyle.shimmer, 0.0, 0.50);
    const moraMs = clamp(rawMora, 20.0, 2000.0);
    const pauseCommaMs = clamp(env.pause_comma ?? baseStyle.pauseCommaMs, 20.0, 1500.0);
    const pausePeriodMs = clamp(env.pause_period ?? baseStyle.pausePeriodMs, 30.0, 2000.0);
    const swingSemi = clamp(env.swing ?? baseStyle.swingSemi, 0.0, 20.0);
    const hariDb = clamp(env.hari ?? baseStyle.hariDb, 0.0, 18.0);
    const vibRateHz = clamp(env.vibRate ?? env.vib_rate ?? baseStyle.vibRateHz, 0.5, 14.0);
    const vibDepthSemi = clamp(env.vibDepth ?? env.vib_depth ?? baseStyle.vibDepthSemi, 0.0, 3.5);
    const gainDb = clamp(env.gain ?? baseStyle.gainDb, -30.0, 12.0);
    const tail = String(rowValues.tail || baseStyle.tail || 'natural');

    traceRows.push({
      rowIndex: i,
      text: textAxis ? String(rowValues[textAxis.name] || '') : (vowelAxis ? String(rowValues[vowelAxis.name]) : ''),
      inputs: { ...rowValues },
      reduced: {
        pitchHz: Math.round(pitchHz * 10) / 10,
        moraMs: Math.round(moraMs * 10) / 10,
        tractErb: Math.round(tractErb * 100) / 100,
        voicing: Math.round(voicing * 100) / 100,
        breath: Math.round(breath * 100) / 100,
        silkDb: Math.round(silkDb * 10) / 10,
        swingSemi: Math.round(swingSemi * 10) / 10,
        hariDb: Math.round(hariDb * 10) / 10,
        shimmer: Math.round(shimmer * 1000) / 1000,
        gainDb: Math.round(gainDb * 10) / 10
      }
    });

    if (textAxis) {
      const utterance = String(rowValues[textAxis.name] || '').trim();
      if (!utterance) continue;
      // Synthesize an isolated @voice block for this row's reduced parameters and compile via KoeScript!
      const rowVoiceName = `__meta_row_${i}`;
      const rowCss = `${extCss}\n@voice ${rowVoiceName} {
        pitch: ${pitchHz.toFixed(2)}Hz;
        tract: ${tractErb.toFixed(3)}erb;
        voicing: ${voicing.toFixed(3)};
        silk: ${silkDb.toFixed(2)}dB;
        breath: ${breath.toFixed(3)};
        shimmer: ${shimmer.toFixed(4)};
        mora: ${moraMs.toFixed(1)}ms;
        pause-comma: ${pauseCommaMs.toFixed(1)}ms;
        pause-period: ${pausePeriodMs.toFixed(1)}ms;
        swing: ${swingSemi.toFixed(2)}st;
        hari: ${hariDb.toFixed(2)}dB;
        tail: ${tail};
        vibrato: ${vibRateHz.toFixed(2)}Hz ${vibDepthSemi.toFixed(3)}st;
        gain: ${gainDb.toFixed(2)}dB;
      }`;
      const compiled = compileKoeScript(utterance, rowCss, rowVoiceName);
      // Append non-lead keyframes
      for (let k = 1; k < compiled.keyframes.length; k++) {
        allKeyframes.push(compiled.keyframes[k]);
      }
      // Inter-row breath gap if utterance didn't already end with a punctuation pause
      const lastKf = allKeyframes[allKeyframes.length - 1];
      if (i < evaluatedRows.length - 1 && lastKf && lastKf.kind !== 'silence') {
        allKeyframes.push({
          dtMs: Math.min(220.0, pausePeriodMs * 0.75),
          kind: 'silence',
          vowelStart: 'a',
          vowelEnd: 'a',
          airKey: null,
          f0StartHz: 0,
          f0EndHz: 0,
          gainDb: -92.0,
          voicing: 0.0,
          air: 0.0,
          tractErb,
          silkDb,
          shimmer,
          hariDb,
          vibRateHz: 0,
          vibDepthSemi: 0,
          curve: 'step',
          sourceLabel: 'row_gap'
        });
      }
    } else {
      // Musical / Vowel Keyframe Ontology (e.g. `@axes: dt, midi, vib, vowel`)
      const dtMs = clamp(rawMora ?? 220.0, 15.0, 4000.0);
      const rawV = vowelAxis ? String(rowValues[vowelAxis.name] || 'a').trim() : 'a';
      const isSil = rawV === '_' || rawV === 'sil' || rawV === 'rest' || voicing <= 0.02 || (env.f0 !== undefined && env.f0 < 40);
      const nextEval = i < evaluatedRows.length - 1 ? evaluatedRows[i + 1] : null;
      const nextV = nextEval && vowelAxis ? String(nextEval.rowValues[vowelAxis.name] || rawV).trim() : rawV;
      const nextIsSil = nextV === '_' || nextV === 'sil' || nextV === 'rest';

      if (isSil) {
        allKeyframes.push({
          dtMs,
          kind: breath > 0.25 ? 'breath_in' : 'silence',
          vowelStart: 'a',
          vowelEnd: 'a',
          airKey: null,
          f0StartHz: 0,
          f0EndHz: 0,
          gainDb: breath > 0.25 ? gainDb - 6.0 : -92.0,
          voicing: 0.0,
          air: breath > 0.25 ? breath : 0.0,
          tractErb,
          silkDb,
          shimmer,
          hariDb,
          vibRateHz: 0,
          vibDepthSemi: 0,
          curve: 'step',
          sourceLabel: `rest`
        });
      } else {
        // Hold steady pitch over note nucleus + optional portamento glide at note boundary
        const portaRatio = clamp(schema.glideRatio * 0.45, 0.0, 0.45);
        const nextF0 = (!nextIsSil && nextEval)
          ? clamp(assignedScalars.has('pitch') ? nextEval.env.pitch : (assignedScalars.has('f0') ? nextEval.env.f0 : (nextEval.rowValues.f0 ?? pitchHz)), 58.0, 780.0)
          : pitchHz;

        const holdMs = nextEval && !nextIsSil && portaRatio > 0.02 ? dtMs * (1.0 - portaRatio) : dtMs;
        const glideMs = dtMs - holdMs;

        allKeyframes.push({
          dtMs: holdMs,
          kind: rawV === 'N' ? 'nasal' : 'vowel',
          vowelStart: rawV,
          vowelEnd: rawV,
          airKey: null,
          f0StartHz: pitchHz,
          f0EndHz: pitchHz,
          gainDb,
          voicing,
          air: breath,
          tractErb,
          silkDb,
          shimmer,
          hariDb,
          vibRateHz,
          vibDepthSemi,
          curve: 'smooth',
          sourceLabel: `${rawV}:${Math.round(pitchHz)}Hz`
        });

        if (glideMs > 4.0) {
          allKeyframes.push({
            dtMs: glideMs,
            kind: rawV === 'N' ? 'nasal' : 'vowel',
            vowelStart: rawV,
            vowelEnd: nextIsSil ? rawV : nextV,
            airKey: null,
            f0StartHz: pitchHz,
            f0EndHz: nextF0,
            gainDb,
            voicing,
            air: breath,
            tractErb,
            silkDb,
            shimmer,
            hariDb,
            vibRateHz,
            vibDepthSemi: vibDepthSemi * 0.5,
            curve: 'smooth',
            sourceLabel: `glide:${rawV}->${nextV}`
          });
        }
      }
    }
  }

  // Ensure clean trailing release silence
  const tailKf = allKeyframes[allKeyframes.length - 1];
  if (!tailKf || tailKf.kind !== 'silence') {
    allKeyframes.push({
      dtMs: 60.0,
      kind: 'silence',
      vowelStart: 'a',
      vowelEnd: 'a',
      airKey: null,
      f0StartHz: 0,
      f0EndHz: 0,
      gainDb: -92.0,
      voicing: 0.0,
      air: 0.0,
      tractErb: baseStyle.tractErb,
      silkDb: baseStyle.silkDb,
      shimmer: baseStyle.shimmer,
      hariDb: baseStyle.hariDb,
      vibRateHz: 0,
      vibDepthSemi: 0,
      curve: 'step',
      sourceLabel: 'tail'
    });
  }

  const useSolver = opts.enableSolver !== undefined ? opts.enableSolver : schema.solverEnabled;
  const solved = resolveKeyframesToKoe(allKeyframes, {
    ...opts,
    enableSolver: useSolver
  });

  const totalDurationMs = Math.round(allKeyframes.reduce((a, k) => a + k.dtMs, 0));
  return {
    mode: 'meta-symbolic',
    ontology: schema.ontology,
    schema,
    koeBytes: solved.koeBytes,
    keyframes: allKeyframes,
    traceRows,
    totalDurationMs,
    report: solved.report
  };
}

/**
 * Unified Self-Describing .koe Resolver Entrypoint
 * Accepts:
 *   - Binary KOE1 `Uint8Array` / `@bedrock: KOE1-BASE64`
 *   - Self-Describing Spectral-Field `.koe` (`@axes` + `@reduce { erb(f) = ... }`)
 *   - Self-Describing Symbolic / Prosodic / Musical `.koe` (`@axes` + `@reduce { pitch = ... }`)
 *   - Headerless Plain Text / KoeScript + Voice CSS (`"おはよう！"`)
 *
 * Always produces canonical `KOE1` (`52 B / 10 ms`) ready for the unmodified Voice Renderer!
 */
export function resolveMetaKoe(koeInput, opts = {}) {
  const schema = inspectMetaKoeSchema(koeInput);

  if (schema.mode === 'bedrock-koe1') {
    const meta = parseKoeBytes(schema.koeBytes);
    const totalDurationMs = Math.round((meta.totalSamples / meta.sr) * 1000);
    return {
      mode: 'bedrock-koe1',
      ontology: schema.ontology,
      schema,
      koeBytes: schema.koeBytes,
      keyframes: [],
      traceRows: [],
      totalDurationMs,
      frameCount: meta.nFrames,
      byteLength: schema.koeBytes.byteLength,
      kbps: Math.round((schema.koeBytes.byteLength * 8) / Math.max(0.05, meta.totalSamples / meta.sr)) / 1000,
      report: { solverEnabled: false, framesProcessed: meta.nFrames, bedrockPassthrough: true }
    };
  }

  if (schema.mode === 'meta-spectral') {
    const res = resolveSpectralFieldMetaKoe(schema, opts);
    const meta = parseKoeBytes(res.koeBytes);
    return {
      ...res,
      frameCount: meta.nFrames,
      byteLength: res.koeBytes.byteLength,
      kbps: Math.round((res.koeBytes.byteLength * 8) / Math.max(0.05, meta.totalSamples / meta.sr)) / 1000
    };
  }

  if (schema.mode === 'meta-symbolic') {
    const res = resolveSymbolicMetaKoe(schema, opts);
    const meta = parseKoeBytes(res.koeBytes);
    return {
      ...res,
      frameCount: meta.nFrames,
      byteLength: res.koeBytes.byteLength,
      kbps: Math.round((res.koeBytes.byteLength * 8) / Math.max(0.05, meta.totalSamples / meta.sr)) / 1000
    };
  }

  // Mode 4: Headerless Plain Text / KoeScript + Voice CSS
  const res = resolveKoeScript(schema.rawText, opts.voiceCssText || '', opts);
  const meta = parseKoeBytes(res.koeBytes);
  return {
    mode: 'koescript',
    ontology: 'koescript-default',
    schema,
    koeBytes: res.koeBytes,
    keyframes: res.keyframes,
    traceRows: [],
    totalDurationMs: Math.round(res.totalDurationMs),
    frameCount: meta.nFrames,
    byteLength: res.koeBytes.byteLength,
    kbps: Math.round((res.koeBytes.byteLength * 8) / Math.max(0.05, meta.totalSamples / meta.sr)) / 1000,
    report: res.report
  };
}

/**
 * End-to-end helper: Any .koe (binary KOE1, @axes/@reduce ontology, or plain text) -> KOE1 -> 24 kHz PCM
 */
export function renderMetaKoeToWav(koeInput, opts = {}) {
  const resolved = resolveMetaKoe(koeInput, opts);
  const rendered = renderKoeToWav(resolved.koeBytes);
  return {
    ...resolved,
    pcm: rendered.pcm,
    sr: rendered.sr
  };
}

/**
 * Fixed Bedrock Roundtrip Helper: .wav (Float32 PCM, sr) -> KOE1 (52 B / 10ms) -> .wav
 */
export function roundtripWavViaBedrockKoe1(pcm, sr) {
  const koeBytes = encodeWavToKoe(pcm, sr);
  const rendered = renderKoeToWav(koeBytes);
  return {
    koeBytes,
    pcm: rendered.pcm,
    sr: rendered.sr
  };
}
