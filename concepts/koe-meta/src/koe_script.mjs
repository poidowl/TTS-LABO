/**
 * koe_script.mjs — 声スクリプト (KoeScript v1.0 Parser & Variable-dt Vector Keyframe Compiler)
 * 100% clean-room pure JavaScript, zero dependencies, 0 KB external audio.
 *
 * Unites 4 authoring layers in one human- & LLM-friendly text format (.koes):
 *   1. Voice CSS:      @voice hikari { ... } and .whisper { ... }
 *   2. Motifs:         @motif laugh = |: は(75ms, +2st) っ(30ms) :|*3(pitch=-1.2st, gain=-1.2dB)
 *   3. Musical Score:  @hikari: セリフ [.whisper]{ささやき} |: 繰り返し :|*2 _(180ms) えー(340ms, -1st->+6st, ~vib)
 *   4. Vector Path:    @kf { 6ms t_burst 0Hz -4dB v=0 air=0.85 step; 360ms a->o 330Hz 0dB ~vib(5.5Hz,0.35st) }
 */

import {
  parseVoiceCss,
  resolveCascadedStyle,
  applyStyleDeclaration
} from './voice_css.mjs';

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

const DIGRAPH_MAP = {
  'きゃ': ['ky', 'a'], 'きゅ': ['ky', 'u'], 'きょ': ['ky', 'o'],
  'ぎゃ': ['gy', 'a'], 'ぎゅ': ['gy', 'u'], 'ぎょ': ['gy', 'o'],
  'しゃ': ['sh', 'a'], 'しゅ': ['sh', 'u'], 'しょ': ['sh', 'o'], 'しぇ': ['sh', 'e'],
  'じゃ': ['j',  'a'], 'じゅ': ['j',  'u'], 'じょ': ['j',  'o'], 'じぇ': ['j',  'e'],
  'ちゃ': ['ch', 'a'], 'ちゅ': ['ch', 'u'], 'ちょ': ['ch', 'o'], 'ちぇ': ['ch', 'e'],
  'にゃ': ['ny', 'a'], 'にゅ': ['ny', 'u'], 'にょ': ['ny', 'o'],
  'ひゃ': ['hy', 'a'], 'ひゅ': ['hy', 'u'], 'ひょ': ['hy', 'o'],
  'びゃ': ['by', 'a'], 'びゅ': ['by', 'u'], 'びょ': ['by', 'o'],
  'ぴゃ': ['py', 'a'], 'ぴゅ': ['py', 'u'], 'ぴょ': ['py', 'o'],
  'みゃ': ['my', 'a'], 'みゅ': ['my', 'u'], 'みょ': ['my', 'o'],
  'りゃ': ['ry', 'a'], 'りゅ': ['ry', 'u'], 'りょ': ['ry', 'o'],
  'ふぁ': ['f',  'a'], 'ふぃ': ['f',  'i'], 'ふぇ': ['f',  'e'], 'ふぉ': ['f',  'o'],
  'てぃ': ['t',  'i'], 'でぃ': ['d',  'i'], 'とぅ': ['t',  'u'], 'どぅ': ['d',  'u'],
  'うぃ': ['w',  'i'], 'うぇ': ['w',  'e'], 'うぉ': ['w',  'o'],
  'つぁ': ['ts', 'a'], 'つぃ': ['ts', 'i'], 'つぇ': ['ts', 'e'], 'つぉ': ['ts', 'o']
};

const MONO_MAP = {
  'あ': ['', 'a'], 'い': ['', 'i'], 'う': ['', 'u'], 'え': ['', 'e'], 'お': ['', 'o'],
  'ぁ': ['', 'a'], 'ぃ': ['', 'i'], 'ぅ': ['', 'u'], 'ぇ': ['', 'e'], 'ぉ': ['', 'o'],
  'か': ['k', 'a'], 'き': ['ky', 'i'], 'く': ['k', 'u'], 'け': ['k', 'e'], 'こ': ['k', 'o'],
  'が': ['g', 'a'], 'ぎ': ['gy', 'i'], 'ぐ': ['g', 'u'], 'げ': ['g', 'e'], 'ご': ['g', 'o'],
  'さ': ['s', 'a'], 'し': ['sh', 'i'], 'す': ['s', 'u'], 'せ': ['s', 'e'], 'そ': ['s', 'o'],
  'ざ': ['z', 'a'], 'じ': ['j',  'i'], 'ず': ['z', 'u'], 'ぜ': ['z', 'e'], 'ぞ': ['z', 'o'],
  'た': ['t', 'a'], 'ち': ['ch', 'i'], 'つ': ['ts', 'u'], 'て': ['t', 'e'], 'と': ['t', 'o'],
  'だ': ['d', 'a'], 'ぢ': ['j',  'i'], 'づ': ['z', 'u'], 'で': ['d', 'e'], 'ど': ['d', 'o'],
  'な': ['n', 'a'], 'に': ['ny', 'i'], 'ぬ': ['n', 'u'], 'ね': ['n', 'e'], 'の': ['n', 'o'],
  'は': ['h', 'a'], 'ひ': ['hy', 'i'], 'ふ': ['f', 'u'], 'へ': ['h', 'e'], 'ほ': ['h', 'o'],
  'ば': ['b', 'a'], 'び': ['by', 'i'], 'ぶ': ['b', 'u'], 'べ': ['b', 'e'], 'ぼ': ['b', 'o'],
  'ぱ': ['p', 'a'], 'ぴ': ['py', 'i'], 'ぷ': ['p', 'u'], 'ぺ': ['p', 'e'], 'ぽ': ['p', 'o'],
  'ま': ['m', 'a'], 'み': ['my', 'i'], 'む': ['m', 'u'], 'め': ['m', 'e'], 'も': ['m', 'o'],
  'や': ['y', 'a'], 'ゆ': ['y', 'u'], 'よ': ['y', 'o'],
  'ゃ': ['y', 'a'], 'ゅ': ['y', 'u'], 'ょ': ['y', 'o'],
  'ら': ['r', 'a'], 'り': ['ry', 'i'], 'る': ['r', 'u'], 'れ': ['r', 'e'], 'ろ': ['r', 'o'],
  'わ': ['w', 'a'], 'を': ['', 'o'], 'ゔ': ['b', 'u']
};

// Sub-phoneme physical durations (ms): high-resolution bursts (6-14ms) + closures!
export const CONS_TIMING = {
  '':  { manner: 'vowel', cloMs: 0,  noiMs: 0 },
  k:   { manner: 'stop',  cloMs: 28, noiMs: 9,  voiced: false, air: 'k' },
  ky:  { manner: 'stop',  cloMs: 28, noiMs: 11, voiced: false, air: 'ky', glide: 'i' },
  g:   { manner: 'stop',  cloMs: 26, noiMs: 7,  voiced: true,  air: 'k' },
  gy:  { manner: 'stop',  cloMs: 26, noiMs: 8,  voiced: true,  air: 'ky', glide: 'i' },
  t:   { manner: 'stop',  cloMs: 28, noiMs: 8,  voiced: false, air: 't' },
  d:   { manner: 'stop',  cloMs: 22, noiMs: 6,  voiced: true,  air: 't' },
  p:   { manner: 'stop',  cloMs: 30, noiMs: 7,  voiced: false, air: 'p' },
  py:  { manner: 'stop',  cloMs: 30, noiMs: 9,  voiced: false, air: 'p',  glide: 'i' },
  b:   { manner: 'stop',  cloMs: 22, noiMs: 6,  voiced: true,  air: 'p' },
  by:  { manner: 'stop',  cloMs: 22, noiMs: 7,  voiced: true,  air: 'p',  glide: 'i' },
  s:   { manner: 'fric',  cloMs: 0,  noiMs: 56, voiced: false, air: 's' },
  sh:  { manner: 'fric',  cloMs: 0,  noiMs: 58, voiced: false, air: 'sh', glide: 'i' },
  z:   { manner: 'fric',  cloMs: 0,  noiMs: 42, voiced: true,  air: 's' },
  j:   { manner: 'fric',  cloMs: 10, noiMs: 38, voiced: true,  air: 'sh', glide: 'i' },
  ts:  { manner: 'affr',  cloMs: 24, noiMs: 36, voiced: false, air: 's' },
  ch:  { manner: 'affr',  cloMs: 24, noiMs: 38, voiced: false, air: 'sh', glide: 'i' },
  h:   { manner: 'aspir', cloMs: 0,  noiMs: 42, voiced: false },
  hy:  { manner: 'fric',  cloMs: 0,  noiMs: 48, voiced: false, air: 'sh', glide: 'i' },
  f:   { manner: 'fric',  cloMs: 0,  noiMs: 46, voiced: false, air: 'f' },
  m:   { manner: 'nasal', cloMs: 38, noiMs: 0 },
  my:  { manner: 'nasal', cloMs: 38, noiMs: 0,  glide: 'i' },
  n:   { manner: 'nasal', cloMs: 36, noiMs: 0 },
  ny:  { manner: 'nasal', cloMs: 38, noiMs: 0,  glide: 'i' },
  r:   { manner: 'tap',   cloMs: 16, noiMs: 0 },
  ry:  { manner: 'tap',   cloMs: 16, noiMs: 0,  glide: 'i' },
  y:   { manner: 'glide', cloMs: 0,  noiMs: 0,  glide: 'i' },
  w:   { manner: 'glide', cloMs: 0,  noiMs: 0,  glide: 'w' }
};

const ASCII_WORD_KANA = {
  koescript: 'こえすくりぷと', koe1: 'こえわん', koe: 'こえ',
  llm: 'えるえるえむ', css: 'しーえすえす', svg: 'えすぶいじー',
  tts: 'てぃーてぃーえす', js: 'じぇいえす', ai: 'えーあい',
  wav: 'わぶ', ok: 'おっけー'
};
const ASCII_LETTER_KANA = {
  a:'えー', b:'びー', c:'しー', d:'でぃー', e:'いー', f:'えふ', g:'じー',
  h:'えいち', i:'あい', j:'じぇい', k:'けー', l:'える', m:'えむ', n:'えぬ',
  o:'おー', p:'ぴー', q:'きゅー', r:'あーる', s:'えす', t:'てぃー',
  u:'ゆー', v:'ぶい', w:'だぶりゅー', x:'えっくす', y:'わい', z:'ぜっと'
};
function intToJapaneseKana(n) {
  if (n === 0) return 'ぜろ';
  if (n < 0 || n > 99999) return String(n);
  const d = ['', 'いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう'];
  let res = '';
  const man = Math.floor(n / 10000);
  if (man > 0) { res += d[man] + 'まん'; n %= 10000; }
  const sen = Math.floor(n / 1000);
  if (sen > 0) {
    res += (sen === 1 ? 'せん' : sen === 3 ? 'さんぜん' : sen === 8 ? 'はっせん' : d[sen] + 'せん');
    n %= 1000;
  }
  const hyaku = Math.floor(n / 100);
  if (hyaku > 0) {
    res += (hyaku === 1 ? 'ひゃく' : hyaku === 3 ? 'さんびゃく' : hyaku === 6 ? 'ろっぴゃく' : hyaku === 8 ? 'はっぴゃく' : d[hyaku] + 'ひゃく');
    n %= 100;
  }
  const juu = Math.floor(n / 10);
  if (juu > 0) { res += (juu === 1 ? 'じゅう' : d[juu] + 'じゅう'); n %= 10; }
  if (n > 0) res += d[n];
  return res;
}

// Convert Katakana, standalone ASCII acronyms, and standalone integers outside (), [], {} blocks!
export function toHiragana(text) {
  // Preserve directive/modifier blocks (...), [...], @kf{...} intact while converting spoken surface text!
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text.slice(i, i + 3) === '@kf') {
      let j = i + 3;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (text[j] === '{') {
        let depth = 0;
        while (j < text.length) {
          if (text[j] === '{') depth++;
          else if (text[j] === '}') { depth--; if (depth === 0) { j++; break; } }
          j++;
        }
        out += text.slice(i, j);
        i = j;
        continue;
      }
    }
    const ch = text[i];
    if (ch === '(' || ch === '[') {
      const close = ch === '(' ? ')' : ']';
      let depth = 0, j = i;
      while (j < text.length) {
        if (text[j] === ch) depth++;
        else if (text[j] === close) { depth--; if (depth === 0) { j++; break; } }
        j++;
      }
      out += text.slice(i, j);
      i = j;
      continue;
    }
    const code = text.charCodeAt(i);
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60);
      i++;
      continue;
    }
    // Spoken numbers outside modifiers
    const numM = text.slice(i).match(/^\d{1,5}/);
    if (numM) {
      out += intToJapaneseKana(parseInt(numM[0], 10));
      i += numM[0].length;
      continue;
    }
    // Spoken ASCII words/acronyms outside @directives/$motifs
    if (/[a-zA-Z]/.test(ch) && (i === 0 || (text[i - 1] !== '@' && text[i - 1] !== '$' && text[i - 1] !== '.'))) {
      const wM = text.slice(i).match(/^[a-zA-Z0-9]+/);
      if (wM) {
        const wLow = wM[0].toLowerCase();
        if (ASCII_WORD_KANA[wLow]) {
          out += ASCII_WORD_KANA[wLow];
        } else {
          for (const c of wLow) out += ASCII_LETTER_KANA[c] || '';
        }
        i += wM[0].length;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return out;
}

// Parse inline modifier tuple like (340ms, -1st->+6st, +2dB, air=0.4, .soft, ~vib(6Hz, 0.4st))
function parseInlineParen(parenBody) {
  const mod = {
    dtMs: null,
    dtScale: 1.0,
    semiStart: null,
    semiEnd: null,
    gainDeltaDb: 0.0,
    airOverride: null,
    voicingOverride: null,
    vibRateHz: null,
    vibDepthSemi: null,
    classes: [],
    decls: []
  };
  if (!parenBody) return mod;

  // Split by comma outside nested parentheses
  const parts = [];
  let depth = 0, cur = '';
  for (let i = 0; i < parenBody.length; i++) {
    const ch = parenBody[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());

  for (const p of parts) {
    if (!p) continue;
    if (p.startsWith('.')) {
      for (const cls of p.split('.').filter(Boolean)) mod.classes.push(cls);
      continue;
    }
    if (p.startsWith('~vib')) {
      const m = p.match(/^~vib(?:\(([^)]*)\))?$/i);
      if (m && m[1]) {
        const vp = m[1].split(/[,\s]+/).filter(Boolean);
        if (vp[0]) mod.vibRateHz = parseFloat(vp[0]) || 5.5;
        if (vp[1]) mod.vibDepthSemi = parseFloat(vp[1]) || 0.38;
      } else {
        mod.vibRateHz = 5.5;
        mod.vibDepthSemi = 0.38;
      }
      continue;
    }
    // Pitch glide e.g. -2st->+6st or +4st
    const glideM = p.match(/^([+-]?\d+\.?\d*)\s*st\s*->\s*([+-]?\d+\.?\d*)\s*st$/i);
    if (glideM) {
      mod.semiStart = parseFloat(glideM[1]);
      mod.semiEnd = parseFloat(glideM[2]);
      continue;
    }
    const semiM = p.match(/^([+-]?\d+\.?\d*)\s*st$/i);
    if (semiM) {
      const v = parseFloat(semiM[1]);
      mod.semiStart = v;
      mod.semiEnd = v;
      continue;
    }
    const msM = p.match(/^(?:dt\s*=\s*)?(\*?\d+\.?\d*)\s*(ms|s)?$/i);
    if (msM && (msM[2] || p.startsWith('dt'))) {
      const raw = msM[1];
      const unit = (msM[2] || 'ms').toLowerCase();
      if (raw.startsWith('*')) {
        mod.dtScale *= parseFloat(raw.slice(1)) || 1.0;
      } else {
        const val = parseFloat(raw);
        mod.dtMs = unit === 's' ? val * 1000.0 : val;
      }
      continue;
    }
    const dbM = p.match(/^([+-]?\d+\.?\d*)\s*db$/i);
    if (dbM) {
      mod.gainDeltaDb += parseFloat(dbM[1]);
      continue;
    }
    const kvM = p.match(/^([a-zA-Z_-]+)\s*[:=]\s*(.+)$/);
    if (kvM) {
      const k = kvM[1].toLowerCase();
      const v = kvM[2].trim();
      if (k === 'air' || k === 'breath') mod.airOverride = clamp(parseFloat(v), 0.0, 1.0);
      else if (k === 'v' || k === 'voicing') mod.voicingOverride = clamp(parseFloat(v), 0.0, 1.0);
      else if (k === 'dt') {
        if (v.startsWith('*')) mod.dtScale *= parseFloat(v.slice(1)) || 1.0;
        else mod.dtMs = v.endsWith('s') && !v.endsWith('ms') ? parseFloat(v) * 1000.0 : parseFloat(v);
      } else {
        mod.decls.push([k, v]);
      }
    }
  }
  return mod;
}

// Expand $motif references and |: ... :|*N(drift) musical repeat bars!
function expandMotifsAndRepeats(bodyText, motifs, depth = 0) {
  if (depth > 12) return bodyText;
  let s = bodyText;

  // 1. Expand $motif_name
  s = s.replace(/\$([a-zA-Z0-9_-]+)/g, (_, name) => {
    return motifs.has(name) ? ` ${motifs.get(name)} ` : '';
  });

  // 2. Expand innermost |: ... :|*N(optional drift)
  const repRe = /\|:((?:(?!\|:)[\s\S])*?):\|\s*(?:\*\s*(\d+))?(?:\(([^)]*)\))?/;
  while (repRe.test(s)) {
    s = s.replace(repRe, (_, inner, countStr, driftBody) => {
      const count = clamp(parseInt(countStr || '2', 10), 1, 16);
      const driftDecls = [];
      if (driftBody) {
        for (const part of driftBody.split(',')) {
          const kv = part.split(/[:=]/);
          if (kv.length === 2) driftDecls.push([kv[0].trim(), kv[1].trim()]);
        }
      }
      const chunks = [];
      for (let r = 0; r < count; r++) {
        if (r === 0 || driftDecls.length === 0) {
          chunks.push(inner.trim());
        } else {
          // Synthesize cumulative step override [prop=r*delta]{ inner }
          const stepProps = driftDecls.map(([k, v]) => {
            const mAdd = v.match(/^([+-]\d+\.?\d*)([a-zA-Z%]*)$/);
            if (mAdd) {
              const scaled = +(parseFloat(mAdd[1]) * r).toFixed(3);
              return `${k}=${scaled >= 0 ? '+' : ''}${scaled}${mAdd[2]}`;
            }
            const mMul = v.match(/^\*(\d+\.?\d*)$/);
            if (mMul) {
              const scaled = +Math.pow(parseFloat(mMul[1]), r).toFixed(4);
              return `${k}=*${scaled}`;
            }
            return `${k}=${v}`;
          });
          chunks.push(`[${stepProps.join(', ')}]{${inner.trim()}}`);
        }
      }
      return chunks.join(' | ');
    });
  }

  if (/\$[a-zA-Z0-9_-]+/.test(s) && depth < 12) {
    return expandMotifsAndRepeats(s, motifs, depth + 1);
  }
  return s;
}

// Parse explicit @kf { ... } vector keyframe block
function parseExplicitKfBlock(blockText, style) {
  const kfs = [];
  const lines = blockText.split(/[;\n]+/);
  for (const rawLine of lines) {
    const line = rawLine.replace(/\/\/.*$/, '').trim();
    if (!line) continue;
    // Format: <dt> <shape|a->o|_> [f0Hz] [gainDb] [v=..] [air=..] [~vib(..)] [step|linear|easeIn|easeOut|smooth]
    const tokens = line.match(/(?:~vib\([^)]*\)|[^\s]+)/g);
    if (!tokens || tokens.length < 2) continue;

    const dtStr = tokens[0].toLowerCase();
    const dtMs = clamp(
      dtStr.endsWith('s') && !dtStr.endsWith('ms') ? parseFloat(dtStr) * 1000.0 : parseFloat(dtStr),
      2.0,
      4000.0
    );
    if (!Number.isFinite(dtMs)) continue;

    const shapeTok = tokens[1];
    let vowelStart = 'a', vowelEnd = 'a', kind = 'vowel', airKey = null;
    if (shapeTok === '_' || shapeTok === 'sil' || shapeTok === 'pause') {
      kind = 'silence';
    } else if (shapeTok.endsWith('_burst')) {
      kind = 'burst';
      airKey = shapeTok.replace(/_burst$/, '');
    } else if (shapeTok.endsWith('_fric')) {
      kind = 'fric';
      airKey = shapeTok.replace(/_fric$/, '');
    } else if (shapeTok.includes('->')) {
      const [s0, s1] = shapeTok.split('->');
      vowelStart = s0.trim() || 'a';
      vowelEnd = s1.trim() || vowelStart;
    } else {
      vowelStart = shapeTok;
      vowelEnd = shapeTok;
    }

    let f0Start = kind === 'vowel' ? style.pitchHz : 0.0;
    let f0End = f0Start;
    let gainDb = style.gainDb;
    let voicing = kind === 'vowel' ? style.voicing : 0.0;
    let air = kind === 'vowel' ? style.breath : (kind === 'silence' ? 0.0 : 0.78);
    let curve = 'smooth';
    let vibRateHz = 0.0, vibDepthSemi = 0.0;

    for (let ti = 2; ti < tokens.length; ti++) {
      const t = tokens[ti];
      if (/^(step|linear|smooth|easein|easeout)$/i.test(t)) {
        curve = t.toLowerCase();
      } else if (t.startsWith('~vib')) {
        const pm = parseInlineParen(t);
        vibRateHz = pm.vibRateHz ?? style.vibRateHz;
        vibDepthSemi = pm.vibDepthSemi ?? style.vibDepthSemi;
      } else if (/hz$/i.test(t)) {
        if (t.includes('->')) {
          const [h0, h1] = t.split('->');
          f0Start = parseFloat(h0);
          f0End = parseFloat(h1);
        } else {
          f0Start = parseFloat(t);
          f0End = f0Start;
        }
      } else if (/db$/i.test(t)) {
        gainDb = style.gainDb + parseFloat(t);
      } else if (/^(v|voicing)=/i.test(t)) {
        voicing = clamp(parseFloat(t.split('=')[1]), 0.0, 1.0);
      } else if (/^(air|breath)=/i.test(t)) {
        air = clamp(parseFloat(t.split('=')[1]), 0.0, 1.0);
      }
    }

    kfs.push({
      dtMs,
      kind,
      vowelStart,
      vowelEnd,
      airKey,
      f0StartHz: f0Start,
      f0EndHz: f0End,
      gainDb,
      voicing,
      air,
      tractErb: style.tractErb,
      silkDb: style.silkDb,
      shimmer: style.shimmer,
      hariDb: style.hariDb,
      vibRateHz,
      vibDepthSemi,
      curve,
      sourceLabel: `@kf:${shapeTok}`
    });
  }
  return kfs;
}

function parseBracketSelector(specText) {
  const classes = [];
  const decls = [];
  for (const part of specText.split(',')) {
    const s = part.trim();
    if (!s) continue;
    if (s.startsWith('.')) {
      for (const c of s.split('.').filter(Boolean)) classes.push(c);
    } else if (s.includes('=') || s.includes(':')) {
      const idx = s.search(/[:=]/);
      decls.push([s.slice(0, idx).trim(), s.slice(idx + 1).trim()]);
    } else {
      classes.push(s);
    }
  }
  return { classes, decls };
}

// Compile one breath phrase of styled moras into Variable-dt Vector Keyframes!
function compilePhraseMorasToKeyframes(moras, phraseStyle, punctType) {
  const kfs = [];
  if (moras.length === 0) return kfs;

  const nMoras = moras.length;
  // Determine accent kernel (explicit ' marker, else natural rule around ~65% for >=4 moras)
  let accentIdx = moras.findIndex(m => m.accentAfter);
  if (accentIdx < 0 && nMoras >= 4 && phraseStyle.tail !== 'flat') {
    accentIdx = nMoras - 2;
  }

  const totalDurMs = moras.reduce((acc, m) => acc + m.durMs, 0);
  let elapsedMs = 0.0;

  for (let mi = 0; mi < nMoras; mi++) {
    const m = moras[mi];
    const st = m.style;
    const u0 = elapsedMs / Math.max(1.0, totalDurMs);
    const u1 = (elapsedMs + m.durMs) / Math.max(1.0, totalDurMs);

    // Prosodic F0 arch at start & end of this mora (in semitones around st.pitchHz)
    const evalProsodySemi = u => {
      const onset = (mi === 0 && accentIdx !== 0) ? -2.3 * Math.exp(-u * nMoras * 1.4) : 0.0;
      const arch = 2.3 * Math.sin(Math.PI * Math.pow(u, 0.72)) - 2.5 * u;
      let accDrop = 0.0;
      if (accentIdx >= 0) {
        const uAcc = (accentIdx + 0.85) / nMoras;
        accDrop = -3.8 / (1.0 + Math.exp(-(u - uAcc) * nMoras * 3.2));
      }
      let tailSemi = 0.0;
      if (punctType === 'question' && u > 0.70) {
        const qu = (u - 0.70) / 0.30;
        tailSemi = 6.4 * qu * qu;
      } else if (punctType === 'emphatic') {
        tailSemi = 1.6 * Math.sin(Math.PI * u);
      } else if (st.tail === 'bounce' && mi === nMoras - 1 && punctType !== 'question') {
        const bu = Math.max(0.0, (u - u0) / Math.max(0.05, u1 - u0));
        tailSemi = 1.6 * Math.sin(Math.PI * bu);
      } else if (st.tail === 'sigh' && u > 0.78) {
        tailSemi = -2.2 * ((u - 0.78) / 0.22);
      }
      const scale = st.swingSemi / 6.5;
      return (onset + arch + accDrop + tailSemi) * scale;
    };

    const pSemi0 = evalProsodySemi(u0) + (m.mod.semiStart ?? 0.0);
    const pSemi1 = evalProsodySemi(u1) + (m.mod.semiEnd ?? (m.mod.semiStart ?? 0.0));
    const f0A = clamp(st.pitchHz * Math.pow(2.0, pSemi0 / 12.0), 62.0, 760.0);
    const f0B = clamp(st.pitchHz * Math.pow(2.0, pSemi1 / 12.0), 62.0, 760.0);

    const gainDb = st.gainDb + (punctType === 'emphatic' ? 1.6 : 0.0) + m.mod.gainDeltaDb;
    const voicing = m.mod.voicingOverride ?? st.voicing;
    const breath = m.mod.airOverride ?? st.breath;
    const isLastMora = mi === nMoras - 1;

    if (m.kind === 'pause') {
      kfs.push({
        dtMs: m.durMs,
        kind: (m.mod.airOverride && m.mod.airOverride > 0.05) ? 'breath_in' : 'silence',
        vowelStart: m.prevVowel || 'a',
        vowelEnd: m.nextVowel || 'a',
        airKey: null,
        f0StartHz: 0,
        f0EndHz: 0,
        gainDb: -40.0 + m.mod.gainDeltaDb,
        voicing: 0.0,
        air: m.mod.airOverride ?? 0.0,
        tractErb: st.tractErb,
        silkDb: st.silkDb,
        shimmer: st.shimmer,
        hariDb: st.hariDb,
        vibRateHz: 0,
        vibDepthSemi: 0,
        curve: 'step',
        sourceLabel: m.mod.airOverride > 0.05 ? '吸気(_)' : '休符(_)'
      });
      elapsedMs += m.durMs;
      continue;
    }

    if (m.kind === 'geminate') {
      // っ: single crisp vector silence holding upcoming vowel articulatory target!
      kfs.push({
        dtMs: m.durMs,
        kind: 'closure',
        vowelStart: m.nextVowel || m.v || 'a',
        vowelEnd: m.nextVowel || m.v || 'a',
        airKey: null,
        f0StartHz: 0,
        f0EndHz: 0,
        gainDb: -90.0,
        voicing: 0.0,
        air: 0.0,
        tractErb: st.tractErb,
        silkDb: st.silkDb,
        shimmer: st.shimmer,
        hariDb: st.hariDb,
        vibRateHz: 0,
        vibDepthSemi: 0,
        curve: 'step',
        sourceLabel: 'っ'
      });
      elapsedMs += m.durMs;
      continue;
    }

    if (m.kind === 'nasal_mora') {
      kfs.push({
        dtMs: m.durMs,
        kind: 'vowel',
        vowelStart: 'N',
        vowelEnd: 'N',
        airKey: null,
        f0StartHz: f0A,
        f0EndHz: f0B,
        gainDb: gainDb - 1.8,
        voicing,
        air: breath * 0.6,
        tractErb: st.tractErb,
        silkDb: st.silkDb,
        shimmer: st.shimmer,
        hariDb: st.hariDb,
        vibRateHz: m.mod.vibRateHz ?? 0,
        vibDepthSemi: m.mod.vibDepthSemi ?? 0,
        curve: 'smooth',
        isPhraseTail: isLastMora,
        tailStyle: st.tail,
        sourceLabel: 'ん'
      });
      elapsedMs += m.durMs;
      continue;
    }

    // Standard CV mora (possibly coalesced with ー long-vowel extensions!)
    const cSpec = CONS_TIMING[m.c] || CONS_TIMING[''];
    const timeScale = clamp(m.durMs / Math.max(60.0, st.moraMs), 0.55, 1.35);
    const cloMs = Math.min(m.durMs * 0.42, cSpec.cloMs * Math.sqrt(timeScale));
    const noiMs = Math.min(m.durMs * 0.48 - cloMs * 0.3, Math.max(0, cSpec.noiMs * (cSpec.manner === 'stop' ? 1.0 : Math.sqrt(timeScale))));
    const vowMs = Math.max(24.0, m.durMs - cloMs - noiMs);

    // 1. Optional Consonant Closure Keyframe (e.g. 28ms stop occlusion, 16ms /r/ tap, 36ms /m,n/ nasal murmur)
    if (cloMs >= 2.0) {
      if (cSpec.manner === 'nasal') {
        kfs.push({
          dtMs: cloMs,
          kind: 'vowel',
          vowelStart: 'N',
          vowelEnd: cSpec.glide || m.v,
          airKey: null,
          f0StartHz: f0A * 0.98,
          f0EndHz: f0A,
          gainDb: gainDb - 2.5,
          voicing,
          air: breath * 0.5,
          tractErb: st.tractErb,
          silkDb: st.silkDb,
          shimmer: st.shimmer,
          hariDb: st.hariDb,
          vibRateHz: 0,
          vibDepthSemi: 0,
          curve: 'smooth',
          sourceLabel: `${m.raw}:nasal`
        });
      } else if (cSpec.manner === 'tap') {
        kfs.push({
          dtMs: cloMs,
          kind: 'tap',
          vowelStart: m.v,
          vowelEnd: cSpec.glide || m.v,
          airKey: null,
          f0StartHz: f0A,
          f0EndHz: f0A,
          gainDb: gainDb - 10.0,
          voicing,
          air: breath * 0.5,
          tractErb: st.tractErb,
          silkDb: st.silkDb,
          shimmer: st.shimmer,
          hariDb: st.hariDb,
          vibRateHz: 0,
          vibDepthSemi: 0,
          curve: 'easeout',
          sourceLabel: `${m.raw}:tap`
        });
      } else if (cSpec.voiced) {
        // Voiced stop voice-bar (/g, d, b, j/)
        kfs.push({
          dtMs: cloMs,
          kind: 'vowel',
          vowelStart: 'voicebar',
          vowelEnd: 'voicebar',
          airKey: null,
          f0StartHz: f0A * 0.96,
          f0EndHz: f0A * 0.97,
          gainDb: gainDb - 7.5,
          voicing,
          air: 0.04,
          tractErb: st.tractErb,
          silkDb: st.silkDb,
          shimmer: st.shimmer,
          hariDb: st.hariDb,
          vibRateHz: 0,
          vibDepthSemi: 0,
          curve: 'step',
          sourceLabel: `${m.raw}:vbar`
        });
      } else {
        // Silent stop occlusion anticipating target vowel!
        kfs.push({
          dtMs: cloMs,
          kind: 'closure',
          vowelStart: cSpec.glide || m.v,
          vowelEnd: cSpec.glide || m.v,
          airKey: null,
          f0StartHz: 0,
          f0EndHz: 0,
          gainDb: -92.0,
          voicing: 0.0,
          air: 0.0,
          tractErb: st.tractErb,
          silkDb: st.silkDb,
          shimmer: st.shimmer,
          hariDb: st.hariDb,
          vibRateHz: 0,
          vibDepthSemi: 0,
          curve: 'step',
          sourceLabel: `${m.raw}:stop`
        });
      }
    }

    // 2. Sub-10ms Plosive Burst or Fricative/Aspiration Keyframe (dt = 6..58 ms!)
    if (noiMs >= 2.0) {
      const isBurst = cSpec.manner === 'stop';
      const isAspir = cSpec.manner === 'aspir';
      kfs.push({
        dtMs: noiMs,
        kind: isBurst ? 'burst' : (isAspir ? 'aspir' : 'fric'),
        vowelStart: cSpec.glide || m.v,
        vowelEnd: cSpec.glide || m.v,
        airKey: cSpec.air || null,
        f0StartHz: cSpec.voiced ? f0A * 0.97 : 0.0,
        f0EndHz: cSpec.voiced ? f0A : 0.0,
        gainDb: gainDb + (isBurst ? 1.5 : 0.0),
        voicing: cSpec.voiced ? voicing * 0.75 : 0.0,
        air: isBurst ? 0.88 : (isAspir ? 0.62 : 0.80),
        tractErb: st.tractErb,
        silkDb: st.silkDb,
        shimmer: st.shimmer,
        hariDb: st.hariDb,
        vibRateHz: 0,
        vibDepthSemi: 0,
        curve: 'easeout',
        sourceLabel: `${m.raw}:${isBurst ? 'burst' : 'air'}`
      });
    }

    // 3. Vowel Nucleus Keyframe (if palatal/labial glide like きゃ/わ, 28ms glide + sustained nucleus!)
    const f0OnsetKick = (!cSpec.voiced && (cSpec.manner === 'stop' || cSpec.manner === 'fric' || cSpec.manner === 'affr'))
      ? 1.038
      : 1.0;
    const useVib = vowMs >= 195.0 || m.mod.vibRateHz !== null;
    const vibR = useVib ? (m.mod.vibRateHz ?? st.vibRateHz) : 0.0;
    const vibD = useVib ? (m.mod.vibDepthSemi ?? st.vibDepthSemi) : 0.0;

    if (cSpec.glide && vowMs > 42.0) {
      const gMs = Math.min(34.0, vowMs * 0.36);
      const remMs = vowMs - gMs;
      const f0Mid = f0A + (f0B - f0A) * (gMs / vowMs);
      kfs.push({
        dtMs: gMs,
        kind: 'vowel',
        vowelStart: cSpec.glide,
        vowelEnd: m.v,
        airKey: null,
        f0StartHz: f0A * f0OnsetKick,
        f0EndHz: f0Mid,
        gainDb,
        voicing,
        air: breath,
        tractErb: st.tractErb,
        silkDb: st.silkDb,
        shimmer: st.shimmer,
        hariDb: st.hariDb,
        vibRateHz: 0,
        vibDepthSemi: 0,
        curve: 'smooth',
        sourceLabel: `${m.raw}:glide`
      });
      kfs.push({
        dtMs: remMs,
        kind: 'vowel',
        vowelStart: m.v,
        vowelEnd: m.v,
        airKey: null,
        f0StartHz: f0Mid,
        f0EndHz: f0B,
        gainDb,
        voicing,
        air: breath,
        tractErb: st.tractErb,
        silkDb: st.silkDb,
        shimmer: st.shimmer,
        hariDb: st.hariDb,
        vibRateHz: vibR,
        vibDepthSemi: vibD,
        curve: 'smooth',
        isPhraseTail: isLastMora,
        tailStyle: st.tail,
        sourceLabel: m.raw
      });
    } else {
      kfs.push({
        dtMs: vowMs,
        kind: 'vowel',
        vowelStart: m.v,
        vowelEnd: m.v,
        airKey: null,
        f0StartHz: f0A * f0OnsetKick,
        f0EndHz: f0B,
        gainDb,
        voicing,
        air: breath,
        tractErb: st.tractErb,
        silkDb: st.silkDb,
        shimmer: st.shimmer,
        hariDb: st.hariDb,
        vibRateHz: vibR,
        vibDepthSemi: vibD,
        curve: 'smooth',
        isPhraseTail: isLastMora,
        tailStyle: st.tail,
        sourceLabel: m.raw
      });
    }

    elapsedMs += m.durMs;
  }

  return kfs;
}

// Parse inline dialogue text (with [.class]{...}, _(ms), Kana(ms, pitch), @kf{...}) into keyframes
function compileDialogueUtterance(rawLine, sheet, voiceId, baseClasses) {
  const kfs = [];
  let curMoras = [];

  const flushCurPhrase = (punctType, pauseMs, styleForPause) => {
    if (curMoras.length > 0) {
      // Populate prevVowel / nextVowel hints for pauses & geminates
      let lv = 'a';
      for (const m of curMoras) {
        m.prevVowel = lv;
        if (m.v) lv = m.v;
      }
      let nv = 'a';
      for (let idx = curMoras.length - 1; idx >= 0; idx--) {
        curMoras[idx].nextVowel = nv;
        if (curMoras[idx].v) nv = curMoras[idx].v;
      }
      kfs.push(...compilePhraseMorasToKeyframes(curMoras, curMoras[curMoras.length - 1].style, punctType));
      curMoras = [];
    }
    if (pauseMs > 1.0) {
      kfs.push({
        dtMs: pauseMs,
        kind: 'silence',
        vowelStart: 'a',
        vowelEnd: 'a',
        airKey: null,
        f0StartHz: 0,
        f0EndHz: 0,
        gainDb: -92.0,
        voicing: 0.0,
        air: 0.0,
        tractErb: styleForPause.tractErb,
        silkDb: styleForPause.silkDb,
        shimmer: styleForPause.shimmer,
        hariDb: styleForPause.hariDb,
        vibRateHz: 0,
        vibDepthSemi: 0,
        curve: 'step',
        sourceLabel: '間'
      });
    }
  };

  function walkSpan(text, activeClasses, activeDecls) {
    const spanStyle = resolveCascadedStyle(sheet, voiceId, activeClasses, activeDecls);
    const s = toHiragana(text);
    let i = 0;

    const readOptionalParen = pos => {
      if (s[pos] !== '(') return [null, pos];
      let depth = 0, j = pos;
      while (j < s.length) {
        if (s[j] === '(') depth++;
        else if (s[j] === ')') {
          depth--;
          if (depth === 0) return [s.slice(pos + 1, j), j + 1];
        }
        j++;
      }
      return [s.slice(pos + 1), s.length];
    };

    const readBalancedBraces = pos => {
      if (s[pos] !== '{') return ['', pos];
      let depth = 0, j = pos;
      while (j < s.length) {
        if (s[j] === '{') depth++;
        else if (s[j] === '}') {
          depth--;
          if (depth === 0) return [s.slice(pos + 1, j), j + 1];
        }
        j++;
      }
      return [s.slice(pos + 1), s.length];
    };

    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch) || ch === '「' || ch === '」' || ch === '『' || ch === '』') {
        i++; continue;
      }

      // 1. Explicit @kf { ... } block
      if (s.slice(i, i + 3) === '@kf') {
        let j = i + 3;
        while (j < s.length && /\s/.test(s[j])) j++;
        if (s[j] === '{') {
          flushCurPhrase('plain', 0, spanStyle);
          const [body, nextPos] = readBalancedBraces(j);
          kfs.push(...parseExplicitKfBlock(body, spanStyle));
          i = nextPos;
          continue;
        }
      }

      // 2. Scoped style span [.whisper, pitch=+3st]{ ... }
      if (ch === '[') {
        const closeBracket = s.indexOf(']', i + 1);
        if (closeBracket > i) {
          let j = closeBracket + 1;
          while (j < s.length && /\s/.test(s[j])) j++;
          if (s[j] === '{') {
            const spec = parseBracketSelector(s.slice(i + 1, closeBracket));
            const [inner, nextPos] = readBalancedBraces(j);
            walkSpan(inner, activeClasses.concat(spec.classes), activeDecls.concat(spec.decls));
            i = nextPos;
            continue;
          }
        }
      }

      // 3. Explicit Pause / Breath intake _(180ms) or _(120ms, air=0.5)
      if (ch === '_') {
        const [pBody, nextPos] = readOptionalParen(i + 1);
        const mod = parseInlineParen(pBody);
        const durMs = clamp((mod.dtMs ?? spanStyle.pauseCommaMs) * mod.dtScale, 10.0, 3000.0);
        curMoras.push({ kind: 'pause', c: '', v: '', raw: '_', durMs, style: spanStyle, mod, accentAfter: false });
        i = nextPos;
        continue;
      }

      // 4. Ellipsis … or ... -> natural Tame pause
      if (ch === '…' || s.slice(i, i + 2) === '..') {
        let j = i + 1;
        while (j < s.length && (s[j] === '…' || s[j] === '.')) j++;
        flushCurPhrase('plain', spanStyle.pauseCommaMs * 1.35, spanStyle);
        i = j;
        continue;
      }

      // 5. Accent kernel marker ' or ↓
      if (ch === '\'' || ch === '’' || ch === '↓') {
        if (curMoras.length > 0) curMoras[curMoras.length - 1].accentAfter = true;
        i++; continue;
      }

      // 6. Musical barline '|' (flushes motif contour with 0ms gap!) & phrase punctuation
      if (ch === '|') {
        flushCurPhrase('plain', 0, spanStyle);
        i++; continue;
      }
      if (ch === '、' || ch === ',') {
        flushCurPhrase('comma', spanStyle.pauseCommaMs, spanStyle);
        i++; continue;
      }
      if (ch === '？' || ch === '?') {
        let j = i + 1;
        while (j < s.length && (s[j] === '！' || s[j] === '!' || s[j] === '？' || s[j] === '?')) j++;
        flushCurPhrase('question', spanStyle.pausePeriodMs * 0.9, spanStyle);
        i = j; continue;
      }
      if (ch === '！' || ch === '!') {
        let j = i + 1;
        let hasQ = false;
        while (j < s.length && (s[j] === '！' || s[j] === '!' || s[j] === '？' || s[j] === '?')) {
          if (s[j] === '？' || s[j] === '?') hasQ = true;
          j++;
        }
        flushCurPhrase(hasQ ? 'question' : 'emphatic', spanStyle.pausePeriodMs * 0.9, spanStyle);
        i = j; continue;
      }
      if (ch === '。') {
        flushCurPhrase('period', spanStyle.pausePeriodMs, spanStyle);
        i++; continue;
      }

      // 7. Long vowel extension ー / 〜 -> coalesce directly into previous mora's vector keyframe!
      if (ch === 'ー' || ch === '〜' || ch === '~') {
        const [pBody, nextPos] = readOptionalParen(i + 1);
        const mod = parseInlineParen(pBody);
        const addMs = clamp((mod.dtMs ?? spanStyle.moraMs * 0.95) * mod.dtScale, 20.0, 2500.0);
        if (curMoras.length > 0 && curMoras[curMoras.length - 1].kind === 'cv') {
          const prev = curMoras[curMoras.length - 1];
          prev.durMs += addMs;
          prev.raw += 'ー';
          if (mod.semiEnd !== null) prev.mod.semiEnd = mod.semiEnd;
          if (mod.semiStart !== null && prev.mod.semiStart === null) prev.mod.semiStart = mod.semiStart;
          if (mod.vibRateHz !== null) {
            prev.mod.vibRateHz = mod.vibRateHz;
            prev.mod.vibDepthSemi = mod.vibDepthSemi;
          }
          prev.mod.gainDeltaDb += mod.gainDeltaDb;
        } else {
          curMoras.push({ kind: 'cv', c: '', v: 'a', raw: 'あー', durMs: addMs, style: spanStyle, mod, accentAfter: false });
        }
        i = nextPos;
        continue;
      }

      // 8. Digraphs (きゃ, しゃ, ちょ, ふぁ, てぃ...)
      const two = s.slice(i, i + 2);
      if (DIGRAPH_MAP[two]) {
        const [c, v] = DIGRAPH_MAP[two];
        const [pBody, nextPos] = readOptionalParen(i + 2);
        const mod = parseInlineParen(pBody);
        const moraStyle = (mod.classes.length || mod.decls.length)
          ? resolveCascadedStyle(sheet, voiceId, activeClasses.concat(mod.classes), activeDecls.concat(mod.decls))
          : spanStyle;
        const durMs = clamp((mod.dtMs ?? moraStyle.moraMs * 1.06) * mod.dtScale, 25.0, 3000.0);
        curMoras.push({ kind: 'cv', c, v, raw: two, durMs, style: moraStyle, mod, accentAfter: false });
        i = nextPos;
        continue;
      }

      // 9. Geminate っ & Moraic Nasal ん
      if (ch === 'っ') {
        const [pBody, nextPos] = readOptionalParen(i + 1);
        const mod = parseInlineParen(pBody);
        const durMs = clamp((mod.dtMs ?? spanStyle.moraMs * 0.76) * mod.dtScale, 18.0, 1200.0);
        curMoras.push({ kind: 'geminate', c: '', v: '', raw: 'っ', durMs, style: spanStyle, mod, accentAfter: false });
        i = nextPos;
        continue;
      }
      if (ch === 'ん') {
        const [pBody, nextPos] = readOptionalParen(i + 1);
        const mod = parseInlineParen(pBody);
        const durMs = clamp((mod.dtMs ?? spanStyle.moraMs * 0.96) * mod.dtScale, 25.0, 2000.0);
        curMoras.push({ kind: 'nasal_mora', c: '', v: 'N', raw: 'ん', durMs, style: spanStyle, mod, accentAfter: false });
        i = nextPos;
        continue;
      }

      // 10. Monograph Kana
      if (MONO_MAP[ch]) {
        const [c, v] = MONO_MAP[ch];
        const [pBody, nextPos] = readOptionalParen(i + 1);
        const mod = parseInlineParen(pBody);
        const moraStyle = (mod.classes.length || mod.decls.length)
          ? resolveCascadedStyle(sheet, voiceId, activeClasses.concat(mod.classes), activeDecls.concat(mod.decls))
          : spanStyle;
        const durMs = clamp((mod.dtMs ?? moraStyle.moraMs) * mod.dtScale, 25.0, 3000.0);
        curMoras.push({ kind: 'cv', c, v, raw: ch, durMs, style: moraStyle, mod, accentAfter: false });
        i = nextPos;
        continue;
      }

      i++;
    }
  }

  walkSpan(rawLine, baseClasses, []);
  const endStyle = resolveCascadedStyle(sheet, voiceId, baseClasses, []);
  flushCurPhrase('plain', endStyle.pauseCommaMs * 0.75, endStyle);
  return kfs;
}

/**
 * Compile a complete KoeScript document (+ optional external Voice CSS) into
 * Variable-dt Vector Keyframes!
 */
export function compileKoeScript(scriptText, externalVoiceCss = '', defaultVoiceId = 'hikari') {
  const raw = String(scriptText || '');
  // Strip // line comments (outside CSS blocks) and /* ... */ block comments
  const noBlockComments = raw.replace(/\/\*[\s\S]*?\*\//g, '');

  // Extract inline @voice / .class CSS blocks if embedded inside the script
  const inlineCssBlocks = [];
  const withoutCss = noBlockComments.replace(
    /(@voice\s+[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+)\s*\{[^}]*\}/g,
    match => {
      inlineCssBlocks.push(match);
      return '';
    }
  );

  const sheet = parseVoiceCss(externalVoiceCss + '\n' + inlineCssBlocks.join('\n'), true);

  // Extract @motif name = ... definitions
  const motifs = new Map();
  const dialogueLines = [];
  for (const rawLine of withoutCss.split('\n')) {
    const line = rawLine.replace(/\/\/.*$/, '').trim();
    if (!line) continue;
    const mMotif = line.match(/^@motif\s+([a-zA-Z0-9_-]+)\s*=\s*(.+)$/);
    if (mMotif) {
      motifs.set(mMotif[1].trim(), mMotif[2].trim());
    } else {
      dialogueLines.push(line);
    }
  }

  // Re-join multi-line @kf { ... } blocks or cast blocks cleanly
  const statements = [];
  let buf = '';
  let braceDepth = 0;
  for (const line of dialogueLines) {
    for (const ch of line) {
      if (ch === '{') braceDepth++;
      else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
    }
    buf = buf ? (buf + '\n' + line) : line;
    if (braceDepth === 0) {
      statements.push(buf);
      buf = '';
    }
  }
  if (buf.trim()) statements.push(buf);

  const keyframes = [];
  // 35 ms clean lead-in silence keyframe
  keyframes.push({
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
    tractErb: 0.6,
    silkDb: 3.0,
    shimmer: 0.03,
    hariDb: 8.5,
    vibRateHz: 0,
    vibDepthSemi: 0,
    curve: 'step',
    sourceLabel: 'lead'
  });

  let currentVoice = defaultVoiceId;
  let currentClasses = [];

  for (const stmt of statements) {
    let body = stmt.trim();
    // Optional speaker cast prefix: @hikari: or @minato.soft: or [hikari.hype]
    const castM = body.match(/^(?:@([a-zA-Z0-9_.-]+)\s*:|\[([a-zA-Z0-9_.-]+)\](?!\s*\{))\s*([\s\S]*)$/);
    if (castM) {
      const tag = (castM[1] || castM[2]).trim();
      const parts = tag.split('.').filter(Boolean);
      if (parts.length > 0) {
        if (sheet.voices.has(parts[0])) {
          currentVoice = parts[0];
          currentClasses = parts.slice(1);
        } else {
          currentClasses = parts;
        }
      }
      body = castM[3].trim();
    }
    if (!body) continue;

    const expanded = expandMotifsAndRepeats(body, motifs, 0);
    const lineKfs = compileDialogueUtterance(expanded, sheet, currentVoice, currentClasses);
    keyframes.push(...lineKfs);
  }

  const totalDurationMs = keyframes.reduce((a, k) => a + k.dtMs, 0);
  return {
    keyframes,
    motifsCount: motifs.size,
    voicesAvailable: Array.from(sheet.voices.keys()),
    classesAvailable: Array.from(sheet.classes.keys()),
    totalDurationMs
  };
}
