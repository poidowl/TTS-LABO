// Conditional English phone durations. The only observations at playback
// are the planned sounds and boundaries in the current phrase.
export const clockVersion = "en-clock-1";
const nucleus = /^(?:AA|AE|AH|AO|AW|AY|EH|ER|EY|IH|IY|OW|OY|UH|UW)[012]$/;
const consonant = /^(?:[BDFGKLMNPRSTVWYZ]|CH|DH|HH|JH|NG|SH|TH|ZH)$/;
const kind = e => !e ? "edge" : e.stress!==null ? (e.reduced || !e.stress ? "weak" : "full")
  : ["M","N","NG"].includes(e.phone) ? "nasal"
  : ["L","R","W","Y"].includes(e.phone) ? "glide"
  : ["T","P","K","B","D","G","CH","JH"].includes(e.phone) ? "stop" : "air";
const key = e => e.phone+(e.stress ?? "");

// These names and this order are shared by the fitter and synthesizer.
// Avoid lexical keys, speaker IDs, transcripts and future acoustic inputs.
export function clockFeatures(phrase, i) {
  const p=phrase[i-1], e=phrase[i], q=phrase[i+1], k=key(e), f=kind(e);
  const away=Math.min(3,phrase.length-1-i);
  const begin=p?.wordIndex!==e.wordIndex, end=q?.wordIndex!==e.wordIndex;
  const place=begin ? (end ? "single":"first") : end ? "last":"inside";
  return ["bias","phone/"+k,"edge/"+away,"edge/"+f+"/"+away,
    "word/"+f+"/"+place,"weak/"+f+"/"+Number(e.reduced),
    "prev/"+f+"/"+kind(p),"next/"+f+"/"+kind(q),
    "edge/"+k+"/"+away,"word/"+k+"/"+place,
    "prev/"+k+"/"+kind(p),"next/"+k+"/"+kind(q)];
}

function validTerm(term) {
  if (term==="bias" || /^edge\/[0-3]$/.test(term)) return true;
  const [family,a,b,...rest]=term.split("/");
  if (rest.length) return false;
  const specific=consonant.test(a) || nucleus.test(a);
  if (family==="phone") return specific && b===undefined;
  if (!specific && !/^(?:weak|full|nasal|glide|stop|air)$/.test(a)) return false;
  if (family==="edge") return /^[0-3]$/.test(b);
  if (family==="weak") return !specific && /^[01]$/.test(b);
  if (family==="word") return /^(?:single|first|last|inside)$/.test(b);
  return (family==="prev" || family==="next") &&
    /^(?:weak|full|nasal|glide|stop|air|edge)$/.test(b);
}

export function validateClock(table) {
  if (table?.version!==clockVersion || !table.terms || typeof table.terms!=="object" ||
      !Object.hasOwn(table.terms,"bias")) throw Error("Expected an English clock");
  for (const [name,value] of Object.entries(table.terms)) {
    if (!validTerm(name) || !Array.isArray(value) || value.length!==2 ||
        !Number.isSafeInteger(value[0]) || value[0]<1 ||
        !Number.isFinite(value[1]) || Math.abs(value[1])>2)
      throw Error("Invalid English clock term " + name);
  }
  if (table.release!==undefined) {
    const release=table.release;
    if (!release || typeof release!=="object" || Array.isArray(release) ||
        !Object.keys(release).length) throw Error("Expected stop release times");
    for (const [phone,pair] of Object.entries(release)) {
      if (!/^[BDGPTK]$/.test(phone) || !Array.isArray(pair) || pair.length!==2 ||
          !Number.isSafeInteger(pair[0]) || pair[0]<1 ||
          !Number.isFinite(pair[1]) || pair[1]<-4 || pair[1]>55)
        throw Error("Invalid stop release for "+phone);
    }
  }
  return table;
}

export function measureClock(table, phrase, i) {
  const matches=[];
  let log=0;
  for (const name of clockFeatures(phrase,i)) {
    if (!Object.hasOwn(table.terms,name)) continue;
    const [n,weight]=table.terms[name];
    log+=weight;
    matches.push({name,n,weight});
  }
  return {factor:Math.max(0.5,Math.min(1.8,Math.exp(log))),matches};
}

// Observed times lie on a 1 ms analysis grid. FS01 has 10 ms steps.
// Reserve a closure frame and keep the sole release inside its own stop.
export function placeReleases(phrase,release) {
  for (const [i,e] of phrase.entries()) {
    const next=phrase[i+1];
    if (!Object.hasOwn(release,e.phone) || e.isCoda ||
        e.wordIndex===phrase[i-1]?.wordIndex || e.wordIndex!==next?.wordIndex ||
        next.stress===null) continue;
    const [n,leadMs]=release[e.phone];
    const leadFrames=Math.min(e.hi-e.lo-1,Math.max(1,Math.round(leadMs/10)));
    e.rhythm.release={n,leadMs,leadFrames};
  }
}
