import { phoneClock } from "./clock.mjs";
// General American timing and intonation. Durations are authored hypotheses
// in 10 ms FS01 rows. No silent vowel may be inferred between consonants.
import { readEnglish } from "./words.mjs";
import { delivery, nucleus, timing, terminal, intonate } from "./delivery.mjs";
import { planBreaks } from "./phrasing.mjs";

const ticks = {
  AA:15, AE:15, AH:12, AO:15, AW:17, AY:17, EH:12, ER:15, EY:16,
  IH:10, IY:16, OW:16, OY:18, UH:11, UW:15,
  P:8, T:8, K:9, B:7, D:7, G:8, CH:11, JH:12,
  F:10, V:8, TH:7, DH:7, S:12, Z:10, SH:17, ZH:9, HH:7,
  M:8, N:8, NG:9, L:8, R:8, W:7, Y:5,
};
const voiceless = new Set("P T K F TH S SH CH".split(" "));
const diphthong = new Set(["AY","AW","OY","EY","OW"]);
const weak = new Set("a an the and or at of for to on from as that is are was were in it has have do can would should could will your".split(" "));
// Prefer the longest licensed English onset when splitting medial consonants.
const onsets = new Set(("P R|B R|T R|D R|K R|G R|F R|TH R|SH R|P L|B L|K L|G L|F L|S L|S M|S N|S P|S K|S T|S W|K W|G W|T W|D W|TH W|S K W|S T R|S P R|S K R|S P L|S K L|P Y|B Y|M Y|F Y|V Y|HH Y|K Y|G Y|S K Y").split("|"));
const breaks = {",":17,";":24,":":20,"—":19,"–":19,".":33,"!":32,"?":34,"\n":42};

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

export function planEnglish(text, options = {}) {
  const { speed = 1, pitch = 165, range = 1 } = options;
  if (typeof text !== "string" || !text.trim() || text.length > 1500)
    throw Error("Expected 1–1500 characters of English");
  for (const [key,v,lo,hi] of [["pitch",pitch,70,520],["speed",speed,0.6,1.65],["range",range,0,1.6]])
    if (!Number.isFinite(v) || v < lo || v > hi) throw RangeError(key + " outside " + lo + "–" + hi);
  const words = readEnglish(text, options);
  if (!words.length) throw Error("No English words");
  const d = delivery(words,options);
  // The shortest phone is 3 hops. Reject an oversized caller-supplied
  // pronunciation before syllabification builds more per-phone objects.
  if (words.reduce((n,w)=>n+w.phones.length,0)*3>6000)
    throw RangeError("Split text into phrases under 60 seconds");
  const parts = words.map(w=>syllabify(w.phones));
  const neutralMs = parts.map((pp,i)=>{
    const reduced = !words[i].after && weak.has(words[i].word.toLowerCase());
    return pp.reduce((ms,_,j)=>ms+10*Math.round(length(pp,j,reduced,false)),0);
  });
  const pauses = d.phrasing==="auto" ? planBreaks(words,neutralMs) : new Map();
  for (const [index,pause] of d.manual) pauses.set(index,pause);
  const clock = phoneClock(), { events, append } = clock, phrases = [];
  let begin = 0;
  function silence(n,fixed=false) { append({phone:"SIL",wordIndex:-1,fixed},n); begin=events.length; }
  silence(8);
  for (const [wordIndex,w] of words.entries()) {
    const pause=pauses.get(wordIndex);
    const last=wordIndex===words.length-1;
    const final=Boolean(w.after || pause || last);
    const pp=parts[wordIndex];
    const highlight = d.marked.has(wordIndex) ? nucleus(pp) : null;
    if (d.marked.has(wordIndex) && !highlight) throw Error("Focus word has no vowel");
    const reduced = !highlight && !final && weak.has(w.word.toLowerCase());
    w.lo = clock.hops;
    if (highlight) w.focus=true;
    for (const [i,p] of pp.entries()) {
      const emphasis=p===highlight;
      const duration=length(pp,i,reduced,final)*timing(p,emphasis,reduced,final,d);
      const n = Math.max(3, Math.round(duration/speed));
      const gain=(p.stress===1 ? 1 : p.stress===2 ? 0 : -2.8) - (reduced ? 2 : 0);
      const db=p.stress===null ? 0 : emphasis ? 3.8+d.gain : gain+(p.stress && !reduced ? d.gain : 0);
      append({...p,wordIndex,reduced,db,...(emphasis ? {emphasis:true} : {})},n);
    }
    // Mark adjacent stressed words when the first ends in an open
    // syllable. Preserve this shared intonation while planning the phones.
    const following = parts[wordIndex+1];
    if (!final && !reduced && pp.at(-1).stress && following?.[0].stress===null &&
        following.find(p=>p.stress!=null)?.stress===1) events.at(-1).separate = true;
    w.hi = clock.hops;
    if (final) {
      const phrase=events.slice(begin);
      const kind=terminal(d,w.after,last,pause && !w.after);
      intonate(phrase,kind,pitch,range,d);
      // Explicit pauses are wall-clock values. Automatic and punctuation
      // pauses follow delivery and rate. The 140 ms tail is render padding.
      const gap=last ? 14 : d.manual.has(wordIndex) ? pause.ms/10 :
        Math.max(1,Math.round((pause ? pause.ms/10 : breaks[w.after] ?? 16)*d.pause/speed));
      phrases.push({first:phrase[0].wordIndex,last:wordIndex,ending:kind,
        pauseMs:last ? 0 : gap*10,reason:last ? "end" : pause?.reason ?? "punctuation"});
      silence(gap, d.manual.has(wordIndex));
    }
  }
  return {words, events, phrases, style:d.style};
}
