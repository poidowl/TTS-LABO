/**
 * voice_css.mjs — 声の CSS (Character & Acting Style Cascade Engine)
 * 100% clean-room pure JavaScript, zero dependencies, 0 KB external audio.
 *
 * Separates "how to speak" (@voice character definitions & .class acting styles)
 * from "what to speak" (KoeScript dialogue & keyframes).
 *
 * Cascade rules (just like CSS):
 *   base defaults -> @voice <name> -> .class1 .class2 -> inline (prop=val) overrides!
 *   Values support:
 *     - Absolute setting:   pitch: 310Hz;   tract: +1.6erb;  tail: bounce;
 *     - Additive delta:     pitch: +3.5st;  silk: +4dB;      breath: +0.2;
 *     - Multiplicative:     mora: *0.85;    swing: *1.4;
 */

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

export const DEFAULT_VOICE_STYLE = Object.freeze({
  id: 'default',
  pitchHz: 240.0,        // Base fundamental frequency (Hz)
  tractErb: 0.60,        // Vocal tract length shift in ERB (-2.4 deep long .. +2.8 short bright)
  voicing: 0.96,         // Vocal fold closure ratio (0.0 pure whisper .. 1.0 full voice)
  silkDb: 3.0,           // >3.4 kHz piriform silk resonance boost (-10 .. +12 dB)
  breath: 0.14,          // Open-phase breath turbulence ratio (0.0 .. 1.0)
  shimmer: 0.04,         // Cycle-to-cycle amplitude micro-roughness (0.0 .. 0.45)
  moraMs: 126.0,         // Standard 1-mora duration (ms)
  pauseCommaMs: 165.0,   // Comma / breath pause duration (ms)
  pausePeriodMs: 280.0,  // Sentence-end pause duration (ms)
  swingSemi: 6.5,        // Phrase intonation swing width (semitones)
  hariDb: 8.5,           // Common-cause 1.1-3.3 kHz glottal adduction swing (dB)
  tail: 'natural',       // Phrase-end habit: 'natural' | 'bounce' | 'sigh' | 'flat' | 'crisp'
  vibRateHz: 5.2,        // Natural sustained-vowel vibrato rate (Hz)
  vibDepthSemi: 0.20,    // Natural sustained-vowel vibrato depth (semitones)
  gainDb: 0.0            // Relative loudness offset (dB)
});

export const BUILTIN_VOICE_CSS = `
/* === 声の CSS: 標準クリーンルーム話者 & 演技クラス定義 (録音データ 0 KB) === */

@voice hikari {
  pitch: 308Hz;
  tract: 1.62erb;
  voicing: 0.96;
  silk: 5.8dB;
  breath: 0.14;
  shimmer: 0.035;
  mora: 120ms;
  pause-comma: 150ms;
  pause-period: 260ms;
  swing: 7.4st;
  hari: 9.2dB;
  tail: bounce;
  vibrato: 5.4Hz 0.24st;
}

@voice minato {
  pitch: 134Hz;
  tract: -0.90erb;
  voicing: 0.95;
  silk: -4.2dB;
  breath: 0.10;
  shimmer: 0.055;
  mora: 130ms;
  pause-comma: 195ms;
  pause-period: 310ms;
  swing: 5.6st;
  hari: 8.4dB;
  tail: sigh;
  vibrato: 4.6Hz 0.18st;
}

@voice sasayaki {
  pitch: 275Hz;
  tract: 1.45erb;
  voicing: 0.0;
  silk: 4.5dB;
  breath: 0.88;
  shimmer: 0.04;
  mora: 142ms;
  pause-comma: 190ms;
  swing: 3.0st;
  tail: sigh;
}

@voice okina {
  pitch: 114Hz;
  tract: -1.15erb;
  voicing: 0.86;
  silk: -7.5dB;
  breath: 0.26;
  shimmer: 0.24;
  mora: 152ms;
  pause-comma: 240ms;
  swing: 8.2st;
  hari: 7.5dB;
  tail: sigh;
  vibrato: 4.3Hz 0.48st;
}

@voice unit00 {
  pitch: 224Hz;
  tract: 0.45erb;
  voicing: 0.99;
  silk: -1.5dB;
  breath: 0.03;
  shimmer: 0.0;
  mora: 118ms;
  pause-comma: 140ms;
  swing: 0.4st;
  hari: 1.5dB;
  tail: flat;
  vibrato: 0Hz 0st;
}

/* どの @voice にも重ね掛けできる演技クラス（声のユーティリティCSS） */
.whisper { voicing: 0.0; breath: 0.86; mora: *1.16; gain: -2dB; }
.soft    { pitch: -1.5st; swing: *0.75; breath: +0.18; hari: -2.5dB; gain: -2.5dB; tail: sigh; }
.hype    { pitch: +3.2st; swing: *1.42; mora: *0.86; hari: +2.8dB; gain: +2.0dB; tail: bounce; }
.tame    { mora: *1.75; pitch: -1.2st; hari: +1.5dB; }
.fast    { mora: *0.74; pause-comma: *0.65; }
.robo    { swing: 0.25st; hari: 1.4dB; shimmer: 0.0; vibrato: 0Hz 0st; tail: flat; }
`;

function parseNumericToken(raw) {
  const s = String(raw).trim();
  if (!s) return null;
  let mode = 'set';
  let body = s;
  if (s.startsWith('*')) {
    mode = 'mul';
    body = s.slice(1);
  } else if (s.startsWith('+') || s.startsWith('-')) {
    mode = 'delta_or_signed';
  }
  const m = body.match(/^([+-]?(?:\d+\.?\d*|\.\d+))\s*([a-zA-Z%]*)$/);
  if (!m) return null;
  return {
    mode,
    hasExplicitSign: s.startsWith('+') || s.startsWith('-'),
    num: parseFloat(m[1]),
    unit: (m[2] || '').toLowerCase()
  };
}

function applyRuleOp(currentVal, tok, lo, hi, allowSignedSet = false) {
  if (!tok || !Number.isFinite(tok.num)) return currentVal;
  if (tok.mode === 'mul') return clamp(currentVal * tok.num, lo, hi);
  if (tok.hasExplicitSign && !allowSignedSet) return clamp(currentVal + tok.num, lo, hi);
  return clamp(tok.num, lo, hi);
}

/**
 * Apply a single declaration (prop, rawVal, isModifierLayer) onto a mutable style object.
 * On @voice blocks (isModifierLayer=false), signed properties like tract: -0.9erb or silk: -4dB set the value;
 * on .class or inline overrides (isModifierLayer=true), + / - act as relative deltas!
 */
export function applyStyleDeclaration(style, rawProp, rawVal, isModifierLayer = false) {
  const prop = String(rawProp).trim().toLowerCase();
  const valStr = String(rawVal).trim();
  if (!prop || !valStr) return style;

  if (prop === 'tail') {
    if (['natural', 'bounce', 'sigh', 'flat', 'crisp'].includes(valStr.toLowerCase())) {
      style.tail = valStr.toLowerCase();
    }
    return style;
  }

  if (prop === 'vibrato' || prop === 'vib') {
    if (valStr === 'none' || valStr === 'off') {
      style.vibRateHz = 0.0;
      style.vibDepthSemi = 0.0;
      return style;
    }
    const parts = valStr.split(/\s+/);
    const tRate = parseNumericToken(parts[0]);
    const tDepth = parts[1] ? parseNumericToken(parts[1]) : null;
    if (tRate) style.vibRateHz = applyRuleOp(style.vibRateHz, tRate, 0.0, 14.0, !isModifierLayer);
    if (tDepth) style.vibDepthSemi = applyRuleOp(style.vibDepthSemi, tDepth, 0.0, 3.0, !isModifierLayer);
    return style;
  }

  const tok = parseNumericToken(valStr);
  if (!tok) return style;

  switch (prop) {
    case 'pitch':
    case 'f0': {
      if (tok.unit === 'st' || tok.unit === 'semi') {
        style.pitchHz = clamp(style.pitchHz * Math.pow(2.0, tok.num / 12.0), 65.0, 680.0);
      } else if (tok.mode === 'mul') {
        style.pitchHz = clamp(style.pitchHz * tok.num, 65.0, 680.0);
      } else if (isModifierLayer && tok.hasExplicitSign) {
        style.pitchHz = clamp(style.pitchHz + tok.num, 65.0, 680.0);
      } else {
        style.pitchHz = clamp(tok.num, 65.0, 680.0);
      }
      break;
    }
    case 'tract': {
      style.tractErb = applyRuleOp(style.tractErb, tok, -2.6, 3.2, !isModifierLayer);
      break;
    }
    case 'voicing':
    case 'v': {
      style.voicing = applyRuleOp(style.voicing, tok, 0.0, 1.0, !isModifierLayer);
      break;
    }
    case 'silk': {
      style.silkDb = applyRuleOp(style.silkDb, tok, -14.0, 14.0, !isModifierLayer);
      break;
    }
    case 'breath':
    case 'air': {
      style.breath = applyRuleOp(style.breath, tok, 0.0, 1.0, !isModifierLayer);
      break;
    }
    case 'shimmer': {
      style.shimmer = applyRuleOp(style.shimmer, tok, 0.0, 0.45, !isModifierLayer);
      break;
    }
    case 'mora':
    case 'dt': {
      style.moraMs = applyRuleOp(style.moraMs, tok, 35.0, 480.0, !isModifierLayer);
      break;
    }
    case 'speed':
    case 'rate': {
      if (tok.num > 0.1) {
        const factor = 1.0 / clamp(tok.num, 0.35, 2.5);
        style.moraMs = clamp(style.moraMs * factor, 35.0, 480.0);
        style.pauseCommaMs = clamp(style.pauseCommaMs * factor, 30.0, 900.0);
      }
      break;
    }
    case 'pause-comma':
    case 'comma': {
      style.pauseCommaMs = applyRuleOp(style.pauseCommaMs, tok, 20.0, 1200.0, !isModifierLayer);
      break;
    }
    case 'pause-period':
    case 'period': {
      style.pausePeriodMs = applyRuleOp(style.pausePeriodMs, tok, 40.0, 1800.0, !isModifierLayer);
      break;
    }
    case 'swing': {
      style.swingSemi = applyRuleOp(style.swingSemi, tok, 0.0, 16.0, !isModifierLayer);
      break;
    }
    case 'hari': {
      style.hariDb = applyRuleOp(style.hariDb, tok, 0.0, 14.0, !isModifierLayer);
      break;
    }
    case 'gain':
    case 'vol': {
      style.gainDb = applyRuleOp(style.gainDb, tok, -24.0, 12.0, !isModifierLayer);
      break;
    }
    default:
      break;
  }
  return style;
}

/**
 * Parse a Voice CSS stylesheet into { voices: Map<string, decls[]>, classes: Map<string, decls[]> }
 */
export function parseVoiceCss(cssText, includeBuiltins = true) {
  const sheet = {
    voices: new Map(),
    classes: new Map()
  };

  const fullText = (includeBuiltins ? BUILTIN_VOICE_CSS + '\n' : '') + String(cssText || '');
  const clean = fullText.replace(/\/\*[\s\S]*?\*\//g, '');
  const blockRe = /(@voice\s+[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+)\s*\{([^}]*)\}/g;

  let m;
  while ((m = blockRe.exec(clean)) !== null) {
    const selector = m[1].trim();
    const body = m[2].trim();
    const decls = [];
    for (const part of body.split(';')) {
      const idx = part.indexOf(':');
      if (idx < 0) continue;
      const prop = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      if (prop && val) decls.push([prop, val]);
    }
    if (selector.startsWith('@voice')) {
      const id = selector.replace(/^@voice\s+/, '').trim();
      const prev = sheet.voices.get(id) || [];
      sheet.voices.set(id, prev.concat(decls));
    } else if (selector.startsWith('.')) {
      const cls = selector.slice(1).trim();
      const prev = sheet.classes.get(cls) || [];
      sheet.classes.set(cls, prev.concat(decls));
    }
  }
  return sheet;
}

/**
 * Resolve final Voice Style by cascading:
 *   DEFAULT_VOICE_STYLE -> @voice <voiceId> -> [.classList] -> inlineDecls ([prop, val][])
 */
export function resolveCascadedStyle(sheet, voiceId = 'hikari', classList = [], inlineDecls = []) {
  const resolved = { ...DEFAULT_VOICE_STYLE, id: voiceId || 'hikari' };
  const voiceDecls = sheet.voices.get(voiceId);
  if (voiceDecls) {
    for (const [p, v] of voiceDecls) applyStyleDeclaration(resolved, p, v, false);
  }
  for (const cls of classList) {
    const cName = cls.startsWith('.') ? cls.slice(1) : cls;
    const cDecls = sheet.classes.get(cName);
    if (cDecls) {
      for (const [p, v] of cDecls) applyStyleDeclaration(resolved, p, v, true);
    }
  }
  for (const [p, v] of inlineDecls) {
    applyStyleDeclaration(resolved, p, v, true);
  }
  return resolved;
}
