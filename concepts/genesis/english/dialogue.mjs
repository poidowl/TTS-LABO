// Two synthetic voices, one English score → FS01 → Sparkless path.
// These are authored performance directions. No audio or listener labels
// are used to decide which word to stress.
import {readEnglish} from "./words.mjs";
import {speakEnglish} from "./speak.mjs";

const voices = {
  A: {pitch:202, tract:1.055, range:1.05},
  B: {pitch:145, tract:0.95, range:0.92},
};
const hz = 48000, hop = hz / 100;
const acknowledgements = new Set(["yes","yeah","yep","okay","ok","right","sure","exactly","absolutely","wow","oh","great","thanks","really"]);
const wh = new Set(["what","what's","who","who's","when","which","where","where's","how","why","whose"]);
const particles = new Set("a an the to for of and at on in is are was were do does did would can will it my your i you we they he she this that".split(" "));
const fold = w=>(w.spoken?.join(" ") ?? w.word).toLowerCase().replaceAll("’","'");

// Only mark a replacement if the surrounding words give us evidence.
// A single word after "No" can be a correction without a shared frame.
function replacement(now, before) {
  const skip = now[0]==="no" || now[0]==="actually" ? 1 : 0;
  if (skip && now.length===2 && !particles.has(now[1]) && now[1]!=="way") return 1;
  const body = now.slice(skip);
  if (body.length<2 || body.length!==before.length) return null;
  const changed = body.flatMap((w,i)=>w!==before[i] ? [i] : []);
  return changed.length===1 && !particles.has(body[changed[0]]) ? changed[0]+skip : null;
}

function respond(now, previous, question, bang) {
  const first = now[0], isWh = wh.has(first);
  if (previous && question && now.length<=5 && !isWh) {
    const overlap = now.findLastIndex(w=>!particles.has(w) && previous.keys.includes(w));
    if (overlap>=0 && now.every(w=>particles.has(w) || previous.keys.includes(w))) return {cue:"echo", focus:overlap, ending:"rise", gap:170};
  }
  if (previous && !question) {
    const changed = replacement(now,previous.keys);
    if (changed!==null) return {cue:"contrast", focus:changed, ending:"fall", gap:195};
    // Reply to an explicit choice with the chosen alternative in focus.
    if (previous.question && previous.keys.includes("or")) {
      const choice = now.findLastIndex(w=>!particles.has(w) && previous.keys.includes(w));
      if (choice>=0) return {cue:"reply",focus:choice,ending:"fall",gap:245};
    }
  }
  if (question) return {cue:"question",ending:isWh ? "fall" : "rise",gap:265};
  if (["well","maybe","um","hmm"].includes(first))
    return {cue:"hesitation",ending:"fall-rise",gap:470};
  if (acknowledgements.has(first) && now.length<=3)
    return {cue:"agreement",gap:150};
  if (bang) return {cue:"exclamation",gap:175};
  return {cue:previous ? "reply" : "opening",gap:previous?.question ? 280 : 240};
}

function prepare(lines, {acted=true,dictionary,spelling,contrast,rhythm,keepTempo,linking=false,strict=false}={}) {
  if (!Array.isArray(lines) || !lines.length || lines.length>40)
    throw Error("Expected 1 to 40 turns");
  if (typeof acted!=="boolean") throw Error("Expected a boolean for acted");
  let previous, total = 0;
  return lines.map((line,i)=>{
    const {speaker,text,pronunciations} = line ?? {};
    if (speaker!=="A" && speaker!=="B") throw Error("Use speaker A or B on line "+(i+1));
    if (typeof text!=="string" || !text.trim() || text.length>240 || (total+=text.length)>2400)
      throw Error("Use 1–240 characters per line and up to 2400 in total");
    const prior = previous?.speaker!==speaker ? previous : null;
    const previousWords = prior?.words;
    const words = readEnglish(text,{dictionary,spelling,strict,previousWords,pronunciations});
    if (!words.length) throw Error("Missing English words on line "+(i+1));
    const keys = words.map(fold), last = words.at(-1);
    const question = last.after==="?";
    const direction = acted ? respond(keys,prior,question,last.after==="!") : {cue:"plain",gap:300};
    const {cue,ending,gap} = direction;
    // Keep the author's explicit capitals. Do not override earlier
    // sentence boundaries or the melody of internal questions.
    const capitals = words.some(w=>/[a-z]/.test(w.word)) &&
      words.some(w=>w.source!=="letters" && /^[A-Z]{2,}$/.test(w.word));
    const multi = words.slice(0,-1).some(w=>/[.?!]/.test(w.after));
    const focus = capitals || multi ? undefined : direction.focus;
    const style = cue==="plain" ? "plain" : cue==="hesitation" ? "reflective" :
      cue==="exclamation" ? "lively" : "conversational";
    const gapMs = i===0 ? 0 : acted && !prior ? 315 : gap;
    const options = {...voices[speaker],dictionary,spelling,contrast,rhythm,keepTempo,linking,strict,previousWords,pronunciations,style,focus,ending:multi ? undefined : ending};
    previous = {speaker,keys,question,words};
    return {speaker,text,cue,gapMs,options};
  });
}

export function renderDialogue(lines, options={}) {
  const planned = prepare(lines,options);
  const chunks = [], turns = [];
  let end = 0;
  for (const {speaker,text,cue,gapMs,options:settings} of planned) {
    const result = speakEnglish(text,settings);
    const {audio,words,events,phrases} = result;
    // One hop on either side retains the whole overlap-add window.
    // Gap means time between planned speech boundaries, including tails.
    const lo = words[0].lo*hop, hi = words.at(-1).hi*hop;
    const start = turns.length ? end+gapMs*hz/1000 : lo;
    const offset = start-lo;
    end = offset+hi;
    const a = lo-hop, b = hi+hop;
    if (audio.subarray(0,a).some(v=>v!==0) || audio.subarray(b).some(v=>v!==0))
      throw Error("Unexpected audio outside renderer padding");
    chunks.push({samples:audio.slice(a,b),at:offset+a});
    const ms = sample=>sample/(hz/1000);
    const phoneTiming=words.map(()=>[]);
    for (const e of events) {
      if (e.phone==="SIL") continue;
      phoneTiming[e.wordIndex].push({
        phone:e.phone+(e.stress??""),
        startMs:ms(offset+e.lo*hop),endMs:ms(offset+e.hi*hop),
        ...(e.contrast ? {contrast:e.contrast} : {}),
        ...(e.rhythm ? {rhythm:e.rhythm} : {}),
        ...(e.link ? {link:e.link} : {}),
      });
    }
    let from=0;
    const wordsMs = words.map((w,j)=>{
      const index=text.indexOf(w.word,from);
      if (index<0) throw Error("Lost English caption alignment");
      from=index+w.word.length;
      return {
        offset:index, ...(w.letters ? {letters:w.letters} : {}), ...(w.spoken ? {spoken:w.spoken} : {}),
        word:w.word, startMs:ms(offset+w.lo*hop),endMs:ms(offset+w.hi*hop),
        focus:Boolean(w.focus),source:w.source,phones:w.phones,timing:phoneTiming[j],
        ...(w.cue ? {cue:w.cue} : {}),
      };
    });
    turns.push({speaker,text,cue,gapMs,startMs:ms(start),endMs:ms(end),
      focusWord:words.find(w=>w.focus)?.word ?? null,
      style:result.style,ending:phrases.at(-1).ending,words:wordsMs,
      phones:events.filter(e=>e.phone!=="SIL").map(e=>e.phone+(e.stress??""))});
  }
  const audio = new Float32Array(end+14*hop);
  for (const chunk of chunks) audio.set(chunk.samples,chunk.at);
  return {sampleRate:hz,audio,turns};
}

// Rebuild from the script and supplied rules, never from stored timing.
// Compare the entire public trace. The reported spectral peak can differ
// by a few last digits between JS math libraries.
function sameTrace(a,b) {
  if (a===b) return true;
  if (typeof a==="number" && typeof b==="number") return Math.abs(a-b)<1e-9;
  if (!a || !b || typeof a!=="object" || typeof b!=="object" ||
      Array.isArray(a)!==Array.isArray(b)) return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length &&
    keys.every(k=>Object.hasOwn(b,k) && sameTrace(a[k],b[k]));
}

export function replayDialogue(plan,{dictionary,spelling,contrast,contour,rhythm}={}) {
  const {lines,acted,useContrast,motion=false,linking=false,pace,turns}=plan ?? {};
  if (typeof acted!=="boolean" || typeof useContrast!=="boolean" ||
      typeof linking!=="boolean" || typeof motion!=="boolean" || (motion && !useContrast) ||
      !["plain","fixed","clock"].includes(pace) || !Array.isArray(lines) ||
      !Array.isArray(turns) || lines.length!==turns.length)
    throw Error("Invalid speech plan");
  if (motion && !contour?.contour) throw Error("Missing English contour table");
  if (useContrast && !motion && !contrast) throw Error("Missing English contrast table");
  if (pace!=="plain" && !rhythm) throw Error("Missing English rhythm table");
  const result=renderDialogue(lines,{
    dictionary,spelling,acted,linking,contrast:motion ? contour : useContrast ? contrast : undefined,
    rhythm:pace==="plain" ? undefined : rhythm,keepTempo:pace==="fixed",
  });
  // Compare JSON data as saved, including the omission of undefined fields.
  if (!sameTrace(JSON.parse(JSON.stringify(result.turns)),turns))
    throw Error("Speech plan does not match the script or this version of the rules");
  return result;
}
