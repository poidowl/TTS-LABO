/**
 * neon/dm01/demon_dm02_resolver.mjs
 *
 * Ultra-Thin Zero-EQ Japanese Text -> DM02 (`8 B / 10 ms = 6.4 kbps`) Resolver.
 *
 * Design proof:
 *   Because `DM02` (`dm02_body_codec.mjs`) locks `demon`'s entire physical vocal anatomy,
 *   LF flute glottis, subglottal trachea, piriform canyon, studio air, and articulatory
 *   inertia INSIDE the format, this resolver contains:
 *     - ZERO EQ / spectral curves
 *     - ZERO glottal tilt / HNR / bandwidth tuning
 *     - ZERO aspiration / air / noise rules
 *   It performs ONLY pure kana -> Japanese phoneme gesture timing + simple phrase F0 contour!
 *
 * Zero neural weights. Zero recorded audio. Zero external dependencies. Deterministic JS.
 */

import {
  DM02_SR,
  DM02_HOP,
  buildDm02FromGestures,
  decodeDm02,
} from "./dm02_body_codec.mjs";

const KANA_MAP = Object.freeze({
  あ:["a"], い:["i"], う:["u"], え:["e"], お:["o"],
  か:["k","a"], き:["k","i"], く:["k","u"], け:["k","e"], こ:["k","o"],
  さ:["s","a"], し:["sh","i"], す:["s","u"], せ:["s","e"], そ:["s","o"],
  た:["t","a"], ち:["ch","i"], つ:["ts","u"], て:["t","e"], と:["t","o"],
  な:["n","a"], に:["n","i"], ぬ:["n","u"], ね:["n","e"], の:["n","o"],
  は:["h","a"], ひ:["h","i"], ふ:["h","u"], へ:["h","e"], ほ:["h","o"],
  ま:["m","a"], み:["m","i"], む:["m","u"], め:["m","e"], も:["m","o"],
  や:["y","a"], ゆ:["y","u"], よ:["y","o"],
  ら:["r","a"], り:["r","i"], る:["r","u"], れ:["r","e"], ろ:["r","o"],
  わ:["w","a"], を:["o"], ん:["N"],
  が:["g","a"], ぎ:["g","i"], ぐ:["g","u"], げ:["g","e"], ご:["g","o"],
  ざ:["z","a"], じ:["j","i"], ず:["z","u"], ぜ:["z","e"], ぞ:["z","o"],
  だ:["d","a"], ぢ:["j","i"], づ:["z","u"], で:["d","e"], ど:["d","o"],
  ば:["b","a"], び:["b","i"], ぶ:["b","u"], べ:["b","e"], ぼ:["b","o"],
  ぱ:["p","a"], ぴ:["p","i"], ぷ:["p","u"], ぺ:["p","e"], ぽ:["p","o"],
  きゃ:["k","y","a"], きゅ:["k","y","u"], きょ:["k","y","o"],
  しゃ:["sh","a"], しゅ:["sh","u"], しょ:["sh","o"],
  ちゃ:["ch","a"], ちゅ:["ch","u"], ちょ:["ch","o"],
  にゃ:["n","y","a"], にゅ:["n","y","u"], にょ:["n","y","o"],
  ひゃ:["h","y","a"], ひゅ:["h","y","u"], ひょ:["h","y","o"],
  みゃ:["m","y","a"], みゅ:["m","y","u"], みょ:["m","y","o"],
  りゃ:["r","y","a"], りゅ:["r","y","u"], りょ:["r","y","o"],
  ぎゃ:["g","y","a"], ぎゅ:["g","y","u"], ぎょ:["g","y","o"],
  じゃ:["j","a"], じゅ:["j","u"], じょ:["j","o"],
  びゃ:["b","y","a"], びゅ:["b","y","u"], びょ:["b","y","o"],
  ぴゃ:["p","y","a"], ぴゅ:["p","y","u"], ぴょ:["p","y","o"],
});

const UNVOICED_STOPS = new Set(["k", "t", "p", "ch", "ts"]);
const VOWELS = new Set(["a", "i", "u", "e", "o", "N"]);
const CONS_MS = Object.freeze({
  k: 30, t: 25, p: 20, ch: 45, ts: 45,
  s: 65, sh: 70, h: 45,
  r: 20, m: 55, n: 45, g: 45, d: 35, b: 35, z: 45, j: 50, y: 30, w: 30,
});

function toHiragana(text) {
  return String(text || "").replace(/[\u30a1-\u30f6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
}

export function kanaToMoras(text) {
  const s = toHiragana(text).trim();
  const moras = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "、" || ch === "," || ch === " ") {
      moras.push({ type: "pause", ms: 130 });
      continue;
    }
    if (ch === "。" || ch === "." || ch === "！" || ch === "!" || ch === "？" || ch === "?") {
      moras.push({ type: "pause", ms: ch === "？" || ch === "?" ? 140 : 180, question: ch === "？" || ch === "?" });
      continue;
    }
    if (ch === "ー") {
      if (moras.length && moras[moras.length - 1].type === "mora") moras[moras.length - 1].long = true;
      continue;
    }
    if (ch === "っ") {
      moras.push({ type: "sokuon", ms: 70 });
      continue;
    }
    const pair = s.slice(i, i + 2);
    if (KANA_MAP[pair]) {
      moras.push({ type: "mora", syms: KANA_MAP[pair] });
      i++;
    } else if (KANA_MAP[ch]) {
      moras.push({ type: "mora", syms: KANA_MAP[ch] });
    }
  }
  return moras;
}

/**
 * Resolve Japanese text into `8 B / 10 ms` DM02 bytes using ZERO EQ / ZERO HNR / ZERO air rules!
 * @param {string} text
 * @param {{ speed?: number, flat?: boolean, leadMs?: number, tailMs?: number }} [options]
 */
export function resolveDemonDm02(text, options = {}) {
  const speed = options.speed ?? 1.0;
  const flat = Boolean(options.flat);
  const moras = kanaToMoras(text);
  if (!moras.length) throw new Error("resolveDemonDm02: empty text");

  // Split into breath phrases at pauses so phrase declination & question lift apply cleanly
  const phrases = [[]];
  for (const m of moras) {
    if (m.type === "pause") {
      if (m.question && phrases[phrases.length - 1].length) phrases[phrases.length - 1].isQuestion = true;
      phrases.push({ pauseMs: m.ms });
      phrases.push([]);
    } else {
      phrases[phrases.length - 1].push(m);
    }
  }

  const events = [];
  const scaleMs = (ms) => Math.max(10, Math.round(ms / speed / 10) * 10);

  for (const ph of phrases) {
    if (!Array.isArray(ph)) {
      events.push({ ms: scaleMs(ph.pauseMs), sym: "sil" });
      continue;
    }
    const moraItems = ph.filter((x) => x.type === "mora");
    const nM = moraItems.length;
    if (!nM) continue;
    let mIdx = 0;

    for (const item of ph) {
      if (item.type === "sokuon") {
        events.push({ ms: scaleMs(item.ms), sym: "sil" });
        continue;
      }
      const u0 = nM > 1 ? mIdx / nM : 0;
      const u1 = nM > 1 ? (mIdx + 1) / nM : 1;
      const isLast = mIdx === nM - 1;
      // Intimate high-teen Japanese breath contour (buoyant accented onset ~326 -> relaxed warm 252-278 Hz body -> tender final lift)
      const f0Curve = (u) => {
        const onsetArch = 64 * Math.exp(-u * 5.2);
        const bodyBase = 266 - 18 * u;
        return bodyBase + onsetArch;
      };
      let f0A = f0Curve(u0);
      let f0B = f0Curve(u1);
      if (isLast) f0B = ph.isQuestion ? Math.min(358, f0A + 68) : Math.min(324, f0A + 44);
      // Real 12 dB intimate breath dynamics (-26.5 dB accented onset -> -37..-39.5 dB melting pillowy ending; zero EQ!)
      const vDrive = isLast ? -38.5 : (-26.5 - 11.5 * Math.pow(u0, 0.72));

      const syms = item.syms;
      for (let s = 0; s < syms.length; s++) {
        const sym = syms[s];
        const isV = VOWELS.has(sym);
        // Natural voiceless stop hold gap (70 ms) before k/t/p/ch/ts when not phrase-initial
        if (!isV && UNVOICED_STOPS.has(sym) && mIdx > 0 && s === 0) {
          events.push({ ms: scaleMs(70), sym: "sil" });
        }
        const baseMs = isV
          ? (item.long ? 145 : isLast ? 115 : mIdx === 0 ? 90 : sym === "u" || sym === "i" ? 55 : 80)
          : (CONS_MS[sym] ?? 40);
        const ev = { ms: scaleMs(baseMs), sym };
        if (!flat) {
          if (isV || (!UNVOICED_STOPS.has(sym) && sym !== "s" && sym !== "sh" && sym !== "h" && sym !== "r")) {
            ev.f0 = isV ? f0A : f0A + 4;
            ev.f0End = isV ? f0B : f0A;
            ev.driveDb = sym === "m" ? vDrive - 7.5
              : sym === "n" || sym === "N" ? vDrive - 5.5
              : sym === "g" || sym === "d" || sym === "b" ? vDrive - 5.0
              : vDrive;
          } else {
            ev.driveDb = sym === "r" ? -46.0 : -43.5;
          }
        }
        events.push(ev);
      }
      mIdx++;
    }
  }

  return buildDm02FromGestures(events, {
    leadMs: options.leadMs ?? 60,
    tailMs: options.tailMs ?? 80,
  });
}

export function synthesizeDemonDm02(text, options = {}) {
  const dm02 = resolveDemonDm02(text, options);
  const pcm = decodeDm02(dm02, { seed: options.seed ?? 20260419 });
  return { dm02, pcm, sr: DM02_SR, hop: DM02_HOP };
}
