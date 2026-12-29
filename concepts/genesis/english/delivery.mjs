// English performance controls. Durations are ratios, pitch offsets are in
// semitones relative to the caller's pitch, and vowel gains are in dB.
// These are editable listening hypotheses, not speaker measurements.
const styles = {
  //                         durations                  melody
  //              stressed  weak  consonant  pause    onset drop accent gain
  plain:          [1,       1,    1,         1,       0.6,  2.6, 1,    0],
  conversational: [1.03,    0.90, 0.96,      0.92,    1.0,  2.4, 1.08, 0],
  lively:         [1.07,    0.82, 0.89,      0.82,    1.9,  2.9, 1.48, 0.75],
  reflective:     [1.19,    1.05, 1.05,      1.48,    0.15, 2.1, 0.68,-0.75],
};
const endings = new Set(["auto", "rise", "fall", "level", "fall-rise"]);

export function delivery(words, options) {
  const {style="plain", focus="auto", ending="auto", pauses=[],
    phrasing=style==="plain" ? "punctuation" : "auto"} = options;
  if (typeof style!=="string" || !Object.hasOwn(styles,style)) throw Error("Unknown style");
  if (!endings.has(ending)) throw Error("Unknown ending");
  if (!["auto","punctuation"].includes(phrasing)) throw Error("Unknown phrasing");
  const marked = new Set();
  if (focus==="auto") {
    // A block of capitals, a spelled initialism and the pronoun I are
    // ambiguous in isolation. An explicit index always takes precedence.
    if (words.some(w=>/[a-z]/.test(w.word))) words.forEach((w,i)=>{
      if (w.source!=="letters" && /^[A-Z]{2,}$/.test(w.word)) marked.add(i);
    });
  } else if (focus!=="none") {
    if (!Number.isInteger(focus) || !words[focus]) throw RangeError("Bad focus word index");
    marked.add(focus);
  }
  const manual = new Map();
  if (!Array.isArray(pauses)) throw Error("Expected pauses array");
  for (const item of pauses) {
    const {after,ms}=item ?? {};
    if (!Number.isInteger(after) || after<0 || after>=words.length-1 || manual.has(after) ||
        !Number.isInteger(ms) || ms<10 || ms>2000 || ms%10)
      throw RangeError("Expected one pause per internal boundary, in 10 ms steps from 10 to 2000");
    manual.set(after,{ms,reason:"manual"});
  }
  const [strong,weak,consonant,pause,onset,drop,accent,gain]=styles[style];
  return {style,marked,ending,phrasing,manual,strong,weak,consonant,pause,onset,drop,accent,gain};
}

// The accent belongs to a syllable, not a louder copy of the whole word.
// The lexical stress label is immutable: optional en-1 laws still match it.
export function nucleus(parts) {
  return parts.find(p=>p.stress===1) ?? parts.find(p=>p.stress===2) ??
    parts.find(p=>p.stress!==null);
}

export function timing(p, emphasis, reduced, final, d) {
  if (p.stress===null) return d.consonant;
  if (emphasis) return 1.4*d.strong;
  if (d.style==="reflective" && final && p.stress) return 1.12*d.strong;
  return reduced || !p.stress ? d.weak : d.strong;
}

// Punctuation supplies the default. A directed ending replaces the final
// contour of a sentence, never the continuation at an internal clause.
export function terminal(d, punctuation, last, inferred) {
  if (inferred || /[,;:—–]/.test(punctuation) && !last) return "continue";
  if (d.ending!=="auto") return d.ending;
  if (punctuation==="?") return "rise";
  return /[,;:—–]/.test(punctuation) ? "continue" : "fall";
}

const ease = x => x<=0 ? 0 : x>=1 ? 1 : x*x*(3-2*x);
function boundary(kind,t) {
  if (kind==="fall-rise") return -2.8*ease(t/0.47)+6.3*ease((t-0.47)/0.53);
  return ({rise:5.3,level:0,continue:2.15,fall:-2.8})[kind]*ease(t);
}

// One clock across all words in a phrase. Focus suppresses later lexical
// peaks until the next break. A comma starts a new phrase without erasing
// a focus elsewhere in the sentence.
export function intonate(events, kind, baseHz, range, d) {
  const first = events[0].lo, last = events.at(-1).hi;
  const vowels = events.filter(e => e.stress !== null);
  const end = vowels.at(-1)?.hi ?? last;
  const accents = vowels.filter(e => e.emphasis || e.stress && !e.reduced);
  const focus = accents.find(e=>e.emphasis);
  const peaks = accents.map(e => {
    const lexical = (e.stress===2 ? 1.35 : 2.45) + (e===accents.at(-1) ? 0.65 : 0);
    const prominence = !focus ? 1 : e.lo<focus.lo ? 0.62 : 0.24;
    return {
      at:e.lo + (e.emphasis ? 0.51 : 0.44)*(e.hi-e.lo),
      width:Math.max(6, (e.emphasis ? 0.50 : 0.64)*(e.hi-e.lo)),
      st:e.emphasis ? 5.9 + 1.9*(d.accent-1) : lexical*d.accent*prominence,
    };
  });
  const width = Math.min(kind==="fall-rise"?29:19, Math.max(6,(end-first)*0.56));
  for (const e of events) {
    e.hz = Array.from({length:e.hi-e.lo},(_,j) => {
      const t = e.lo+j+0.5;
      let accent = 0;
      for (const p of peaks) {
        if (p.at > t + 60) break;
        if (p.at >= t - 60) accent = Math.max(accent, p.st * Math.exp(-0.5 * ((t-p.at)/p.width)**2));
      }
      let st = d.onset - d.drop*(t-first)/(last-first) + accent;
      const u = (t-end+width)/width;
      if (kind==="level") {
        // Hold a level final vowel even in a short answer.
        st += (-0.5-st)*ease(u*2);
      } else {
        st += boundary(kind,u);
      }
      // Respect the existing FS01 encoder's legal input band even at
      // simultaneous maximum pitch, range, focus and rising intonation.
      return Math.max(70,Math.min(850,baseHz*2**(st*range/12)));
    });
  }
}
