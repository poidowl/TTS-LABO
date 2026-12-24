// General American timing and intonation. Durations are authored hypotheses
// in 10 ms FS01 rows. No silent vowel may be inferred between consonants.
import { readEnglish } from "./words.mjs";

const ticks = {
  AA:15, AE:15, AH:12, AO:15, AW:17, AY:17, EH:12, ER:15, EY:16,
  IH:10, IY:16, OW:16, OY:18, UH:11, UW:15,
  P:8, T:8, K:9, B:7, D:7, G:8, CH:11, JH:12,
  F:10, V:8, TH:7, DH:7, S:12, Z:10, SH:12, ZH:9, HH:7,
  M:8, N:8, NG:9, L:8, R:8, W:7, Y:7,
};
const voiceless = new Set("P T K F TH S SH CH".split(" "));
const diphthong = new Set(["AY","AW","OY","EY","OW"]);
const weak = new Set("a an the and or at of for to on from as that is are was were in it has have do can would should could will your".split(" "));
// Prefer the longest licensed English onset when splitting medial consonants.
const onsets = new Set(("P R|B R|T R|D R|K R|G R|F R|TH R|SH R|P L|B L|K L|G L|F L|S L|S M|S N|S P|S K|S T|S W|K W|G W|T W|D W|TH W|S K W|S T R|S P R|S K R|S P L|S K L|P Y|B Y|M Y|F Y|V Y|HH Y|K Y|G Y|S K Y").split("|"));
const breaks = {",":17,";":24,":":20,"—":19,"–":19,".":33,"!":32,"?":34,"\n":42};
const ease = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2*x);

function syllabify(phones) {
  const pp = phones.map(key => {
    const m = /^([A-Z]+)([012]?)$/.exec(key);
    if (!m || !Object.hasOwn(ticks, m[1]) || Boolean(m[2]) !== /^[AEIOU]/.test(m[1]))
      throw Error("Bad English phone " + key);
    return { phone:m[1], stress:m[2] ? Number(m[2]) : null };
  });
  const nuclei = pp.flatMap((p,i) => p.stress === null ? [] : [i]);
  let start = 0;
  for (const [syllable, nucleus] of nuclei.entries()) {
    const next = nuclei[syllable + 1];
    let end = next ?? pp.length;
    if (next !== undefined) {
      for (let i = Math.max(nucleus + 1, next - 3); i < next; i++) {
        const cluster = pp.slice(i, next).map(p => p.phone).join(" ");
        if (onsets.has(cluster) || (i === next - 1 && cluster !== "NG")) { end = i; break; }
      }
    }
    for (let i = start; i < end; i++) Object.assign(pp[i], {syllable, isCoda:i > nucleus});
    start = end;
  }
  if (!nuclei.length) for (const p of pp) Object.assign(p,{syllable:0, isCoda:false});
  return pp;
}

function length(parts, index, reduced, final) {
  const {phone, stress, isCoda} = parts[index], next = parts[index+1];
  let n = ticks[phone];
  if (stress !== null) {
    if (!stress) n = phone === "AH" ? 7 : n * 0.72;
    if (stress === 2) n *= 0.87;
    if (next?.isCoda && voiceless.has(next.phone)) n *= phone === "IY" ? 0.90 : 0.78;
    if (final && !parts.slice(index+1).some(q => q.stress !== null)) n *= 1.19;
    if (reduced) n *= 0.79;
    return Math.max(diphthong.has(phone) ? 9 : 5, n);
  }
  if (isCoda && next?.isCoda) n *= 0.73;
  if (next && !isCoda && next.stress === null) n *= 0.8;
  if (reduced) n *= 0.83;
  return n;
}

// Phrase declination, smooth accent peaks, and a terminal rise or fall
// share one continuous clock. No phase reset between two phones.
function intonate(events, punctuation, baseHz, range) {
  const first = events[0].lo, last = events.at(-1).hi;
  const nuclei = events.filter(e => e.stress !== null);
  const end = nuclei.at(-1)?.hi ?? last;
  const accents = nuclei.filter(e => e.stress && !e.reduced);
  const peaks = accents.map(e => ({
    at: e.lo + 0.44 * (e.hi - e.lo), width: Math.max(6, 0.64 * (e.hi - e.lo)),
    st: (e.stress === 2 ? 1.35 : 2.45) + (e === accents.at(-1) ? 0.65 : 0),
  }));
  const tail = punctuation === "?" ? 5.3 : /[,;:—–]/.test(punctuation) ? 2.15 : -2.8;
  const width = Math.min(19, Math.max(6,(end - first) * 0.56));
  for (const e of events) {
    e.hz = Array.from({length:e.hi-e.lo},(_,j) => {
      const t = e.lo + j + 0.5;
      let accent = 0;
      for (const p of peaks) {
        if (p.at > t + 60) break;
        if (p.at >= t - 60) accent = Math.max(accent, p.st * Math.exp(-0.5 * ((t - p.at) / p.width)**2));
      }
      const st = 0.6 - 2.6 * (t-first)/(last-first) + accent + tail * ease((t-end+width)/width);
      return baseHz * 2**(st * range / 12);
    });
  }
}

export function planEnglish(text, options = {}) {
  const { speed = 1, pitch = 165, range = 1 } = options;
  if (typeof text !== "string" || !text.trim() || text.length > 1500)
    throw Error("Expected 1–1500 characters of English");
  for (const [key,v,lo,hi] of [["pitch",pitch,110,310],["speed",speed,0.6,1.65],["range",range,0,1.6]])
    if (!Number.isFinite(v) || v < lo || v > hi) throw RangeError(key + " outside " + lo + "–" + hi);
  const words = readEnglish(text, options);
  if (!words.length) throw Error("No English words");
  const events = [];
  let cursor = 0, begin = 0;
  function append(e,n) {
    events.push({...e,lo:cursor,hi:cursor+n});
    cursor += n;
    if (cursor > 6000) throw Error("Split text into phrases under 60 seconds");
  }
  function silence(n) { append({phone:"SIL",wordIndex:-1},n); begin=events.length; }
  silence(8);
  for (const [wordIndex,w] of words.entries()) {
    const final = Boolean(w.after) || wordIndex === words.length-1;
    const reduced = !final && weak.has(w.word.toLowerCase());
    const parts = syllabify(w.phones);
    w.lo = cursor;
    for (const [i,p] of parts.entries()) {
      const n = Math.max(3, Math.round(length(parts,i,reduced,final) / speed));
      const db = p.stress === null ? 0 : (p.stress===1 ? 1 : p.stress===2 ? 0 : -2.8) - (reduced ? 2 : 0);
      append({...p, wordIndex, reduced, db}, n);
    }
    w.hi = cursor;
    if (final) {
      intonate(events.slice(begin),w.after,pitch,range);
      silence(wordIndex === words.length-1 ? 14 : Math.round((breaks[w.after] ?? 16)/speed));
    }
  }
  return {words, events};
}
