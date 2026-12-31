// General American timing and intonation. Durations are authored hypotheses
// in 10 ms FS01 rows. No silent vowel may be inferred between consonants.
import { clockVersion, validateClock, measureClock, placeReleases } from "./clock.mjs";
import { validateEnglishLaws } from "./laws.mjs";
import { readEnglish } from "./words.mjs";
import { delivery, nucleus, timing, terminal, intonate } from "./delivery.mjs";
import { planBreaks } from "./phrasing.mjs";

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

// Learn a phone's clock once. Preserve contextual shortening, phrase
// lengthening, focus and user rate as separate controls.
function rhythmTable(laws) {
  if (laws === undefined) return null;
  validateEnglishLaws(laws);
  const table = new Map();
  for (const [key, profile] of Object.entries(laws.phones)) {
    if (profile.rhythm === undefined) continue;
    const {n, medianMs} = profile.rhythm ?? {};
    if (!Number.isSafeInteger(n) || n < 1 || n > profile.n ||
        !Number.isFinite(medianMs) || medianMs < 15 || medianMs > 450)
      throw Error("Invalid English rhythm " + key);
    const vowel = /[012]$/.test(key);
    const p = {phone: vowel ? key.slice(0,-1) : key, stress: vowel ? Number(key.at(-1)) : null};
    const baseMs = 10 * length([p], 0, false, false);
    const ratio = Math.max(0.55, Math.min(1.6, medianMs / baseMs));
    table.set(key, {n, medianMs, baseMs, factor: 1 + n / (n + 6) * (ratio - 1)});
  }
  if (!table.size) throw Error("No measured English rhythm. Fit with --rhythm");
  return table;
}

// Distribute the original phrase budget among measured phones only.
// Fix any sub-minimum spans first, then round cumulative boundaries so
// that the last boundary lands on the original hop. Never stretch silences.
function keepTempo(phrase, words, budget) {
  const supported = phrase.filter(e=>e.rhythm);
  const widths = new Map(phrase.map(e=>[e,e.hi-e.lo]));
  let active = supported;
  while (active.length) {
    const scale = budget / active.reduce((sum,e)=>sum+widths.get(e),0);
    const fixed = active.filter(e=>widths.get(e)*scale < 3);
    if (!fixed.length) {
      let end = 0;
      for (const e of active) {
        const start = Math.round(end);
        end += widths.get(e)*scale;
        widths.set(e,Math.round(end)-start);
      }
      break;
    }
    active = active.filter(e=>widths.get(e)*scale >= 3);
    for (const e of fixed) widths.set(e,3);
    budget -= fixed.length*3;
  }
  let cursor = phrase[0].lo, previous;
  for (const e of phrase) {
    const w = words[e.wordIndex];
    if (previous !== w) w.lo = cursor;
    e.lo = cursor;
    cursor += widths.get(e);
    w.hi = e.hi = cursor;
    previous = w;
  }
  return cursor;
}

// At a word boundary a final D can share time with a following weak
// vowel. Move the boundary only, preserving each 10 ms pitch sample and
// leaving pauses, focus, explicit phone edits and all other spans alone.
// The caps come from SLT/BDL label durations. See tour/LINKING.md.
function linkFinalD(events, words) {
  for (let i=1; i+1<events.length; ++i) {
    const previous=events[i-1], d=events[i], vowel=events[i+1];
    if (d.phone!=="D" || !d.isCoda || vowel.stress==null ||
        vowel.wordIndex!==d.wordIndex+1 || (!vowel.reduced && vowel.stress!==0)) continue;
    const left=words[d.wordIndex], right=words[vowel.wordIndex];
    if (left.focus || right.focus || left.source==="edited" || right.source==="edited") continue;
    const cap=previous.phone==="N" ? 4 : 5;
    const moved=d.hi-d.lo-cap;
    if (moved<=0) continue;
    d.link={previous:previous.phone, next:vowel.phone, movedMs:moved*10};
    vowel.hz=d.hz.slice(cap).concat(vowel.hz);
    d.hz=d.hz.slice(0,cap);
    d.hi-=moved;
    vowel.lo=left.hi=right.lo=d.hi;
  }
}

export function planEnglish(text, options = {}) {
  const { speed = 1, pitch = 165, range = 1 } = options;
  if (typeof text !== "string" || !text.trim() || text.length > 1500)
    throw Error("Expected 1–1500 characters of English");
  for (const [key,v,lo,hi] of [["pitch",pitch,110,310],["speed",speed,0.6,1.65],["range",range,0,1.6]])
    if (!Number.isFinite(v) || v < lo || v > hi) throw RangeError(key + " outside " + lo + "–" + hi);
  if (options.linking!==undefined && typeof options.linking!=="boolean") throw TypeError("Expected boolean linking");
  const words = readEnglish(text, options);
  if (!words.length) throw Error("No English words");
  const d = delivery(words,options);
  const parts = words.map(w=>{
    if (!w.partLengths) return syllabify(w.phones);
    // Never reassign a coda to the onset of another word inside $5.08.
    let offset=0, syllables=0;
    return w.partLengths.flatMap(size=>{
      const pp=syllabify(w.phones.slice(offset,offset+size));
      offset+=size;
      for (const p of pp) p.syllable+=syllables;
      syllables=pp.at(-1).syllable+1;
      return pp;
    });
  });
  const conditional = options.rhythm?.version===clockVersion ? validateClock(options.rhythm) : null;
  const clock = conditional ? null : rhythmTable(options.rhythm);
  if (options.keepTempo && !clock && !conditional) throw Error("Keeping tempo requires measured rhythm");
  if (clock) for (const pp of parts) for (const p of pp) {
    const measured = clock.get(p.phone + (p.stress ?? ""));
    if (measured) p.rhythm = measured;
  }
  const neutralMs = parts.map((pp,i)=>{
    const reduced = !words[i].after && weak.has(words[i].word.toLowerCase());
    return pp.reduce((ms,_,j)=>ms+10*Math.round(length(pp,j,reduced,false)*(options.keepTempo ? 1 : pp[j].rhythm?.factor ?? 1)),0);
  });
  const pauses = d.phrasing==="auto" ? planBreaks(words,neutralMs) : new Map();
  for (const [index,pause] of d.manual) pauses.set(index,pause);
  // Compute the conditional clock only after wording, stress, pause and
  // focus decisions. The new duration cannot invent or move a boundary.
  if (conditional) {
    let phrase=[];
    for (const [wordIndex,pp] of parts.entries()) {
      const word=words[wordIndex];
      const final=Boolean(word.after || pauses.has(wordIndex) || wordIndex===words.length-1);
      const reduced=!d.marked.has(wordIndex) && !final && weak.has(word.word.toLowerCase());
      for (const p of pp) phrase.push({...p,wordIndex,reduced});
      if (final) {
        for (const [i,e] of phrase.entries()) e.rhythm=measureClock(conditional,phrase,i);
        let i=0;
        for (let w=phrase[0].wordIndex; w<=wordIndex; w++)
          for (const p of parts[w]) p.rhythm=phrase[i++].rhythm;
        phrase=[];
      }
    }
  }
  const events = [], phrases = [];
  let cursor = 0, begin = 0, budget = 0;
  function append(e,n) {
    events.push({...e,lo:cursor,hi:cursor+n});
    cursor += n;
    if (cursor > 6000) throw Error("Split text into phrases under 60 seconds");
  }
  function silence(n) { append({phone:"SIL",wordIndex:-1},n); begin=events.length; }
  silence(8);
  for (const [wordIndex,w] of words.entries()) {
    const pause=pauses.get(wordIndex);
    const last=wordIndex===words.length-1;
    const final=Boolean(w.after || pause || last);
    const pp=parts[wordIndex];
    const highlight = d.marked.has(wordIndex) ? nucleus(pp) : null;
    if (d.marked.has(wordIndex) && !highlight) throw Error("Focus word has no vowel");
    const reduced = !highlight && !final && weak.has(w.word.toLowerCase());
    w.lo = cursor;
    if (highlight) w.focus=true;
    for (const [i,p] of pp.entries()) {
      const emphasis=p===highlight;
      const base=length(pp,i,reduced,final)*timing(p,emphasis,reduced,final,d);
      const duration=base*(p.rhythm?.factor ?? 1);
      if (options.keepTempo && p.rhythm) budget += Math.max(3,Math.round(base/speed));
      const n = Math.max(3, Math.round(duration/speed));
      const gain=(p.stress===1 ? 1 : p.stress===2 ? 0 : -2.8) - (reduced ? 2 : 0);
      const db=p.stress===null ? 0 : emphasis ? 3.8+d.gain : gain+(p.stress && !reduced ? d.gain : 0);
      append({...p,wordIndex,reduced,db,...(emphasis ? {emphasis:true} : {})},n);
    }
    w.hi = cursor;
    if (final) {
      const phrase=events.slice(begin);
      if (options.keepTempo) {
        cursor = keepTempo(phrase,words,budget);
        budget = 0;
      }
      if (conditional?.release) placeReleases(phrase,conditional.release);
      const kind=terminal(d,w.after,last,pause && !w.after);
      intonate(phrase,kind,pitch,range,d);
      // Explicit pauses are wall-clock values. Automatic and punctuation
      // pauses follow delivery and rate. The 140 ms tail is render padding.
      const gap=last ? 14 : d.manual.has(wordIndex) ? pause.ms/10 :
        Math.max(1,Math.round((pause ? pause.ms/10 : breaks[w.after] ?? 16)*d.pause/speed));
      phrases.push({first:phrase[0].wordIndex,last:wordIndex,ending:kind,
        pauseMs:last ? 0 : gap*10,reason:last ? "end" : pause?.reason ?? "punctuation"});
      silence(gap);
    }
  }
  if (options.linking) linkFinalD(events,words);
  return {words, events, phrases, style:d.style};
}
