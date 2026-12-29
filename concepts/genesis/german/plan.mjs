// Standard German destination. The shared profile is applied only after
// this neutral 220 Hz, 10 ms score has been completed.
import {articulate} from "../english/instrument.mjs";
import {mouth} from "../shared/demo-model.mjs";
import {timing} from "./timing.mjs";
import {phrases} from "./reading.mjs";

// F1/F2/F3 in Hz. Hand-set acoustic hypotheses, including the lowered F2
// and F3 of front rounded vowels. A second triple gives a glide endpoint.
const targets = {
  a:[800,1510,2810], "aː":[820,1400,2780], "ɛ":[625,2060,2870], "ɛː":[640,2090,2890],
  "eː":[440,2380,2990], "ɪ":[455,2210,2950], "iː":[300,2690,3290],
  "ɔ":[610,1040,2580], "oː":[440,890,2530], "ʊ":[460,1180,2520], "uː":[325,785,2400],
  "œ":[585,1650,2390], "øː":[420,1700,2250], "ʏ":[445,1720,2300], "yː":[315,1880,2220],
  "ə":[485,1550,2650], "ɐ":[635,1530,2630], "ɐ̯":[610,1480,2590],
  "aɪ":[810,1450,2750,380,2370,3050], "aʊ":[805,1470,2780,400,920,2500],
  "ɔʏ":[605,1000,2560,415,1930,2460],
};
// Unstressed, short tense vowels in prefixes and loan words.
const tense = ["e","i","o","u","ø","y"];
for (const key of tense) targets[key] = targets[key+"ː"];
const isVowel = k => Object.hasOwn(targets,k);
const glides = new Set(["aɪ","aʊ","ɔʏ"]);
const reduced = new Set(["ɐ","ə","ɐ̯"]);
const nasal = new Set(["m","n","ŋ"]);
// Closest available neighbour shapes for the reusable consonant instrument.
// The vowels, rhotic and both ch sounds are replaced below, frame by frame.
const proxy = {
  a:"AA","aː":"AA",ɛ:"EH","ɛː":"EH","eː":"EY",ɪ:"IH","iː":"IY",ɔ:"AO","oː":"OW",ʊ:"UH","uː":"UW",
  œ:"EH","øː":"EH",ʏ:"IH","yː":"IH",ə:"AH",ɐ:"AH","ɐ̯":"AH",aɪ:"AY",aʊ:"AW",ɔʏ:"OY",
  ç:"SH",x:"HH",ʁ:"L",ʃ:"SH",ŋ:"NG",j:"Y",h:"HH",SIL:"SIL",
};
for (const key of tense) proxy[key] = proxy[key+"ː"];
const boost = {ʃ:3.5,s:2.5,z:3.0,f:4.0,v:1.5,h:5.5,k:2.5,t:1.5,b:3,d:2,g:3};
const hops = {p:8,t:7,k:8,b:6,d:5,g:6,f:10,v:7,s:10,z:8,ʃ:11,ç:9,x:9,h:8,ʁ:5,
  j:5,l:6,m:7,n:6,ŋ:7,ə:5,ɐ:7,"ɐ̯":5};
const mix = (a,b,t) => a.map((x,i)=>x+t*(b[i]-x));
const ease = t => t<=0 ? 0 : t>=1 ? 1 : t*t*(3-2*t);
const pause = e => !e || e.phone==="SIL";

function duration(phone, accent, weak, final, cluster) {
  const n = hops[phone] ?? (phone.endsWith("ː") || glides.has(phone) ? 13 : 7);
  // Shrink toward observed durations without letting unstressed, short
  // tokens collapse a phonemic length contrast or steal the accent.
  const observed=timing[phone]?.[1] ?? n;
  const base=n+0.5*Math.max(-0.4*n,Math.min(0.4*n,observed-n));
  const length = accent ? 1.14 : weak ? 0.81 : 1;
  return Math.max(3, Math.round(1.09*base*length*(cluster?0.8:1)*(final?1.15:1)));
}

function eventsFor(parts) {
  const events = [];
  let cursor = 0;
  const add = (e,n) => {
    events.push({...e,lo:cursor,hi:cursor+n});
    cursor += n;
  };
  for (const {words,bound} of parts) {
    const first = events.length, start = cursor;
    const accents = [];
    for (const [wi,w] of words.entries()) {
      const weak = w.weak && words.length>1;
      for (const [i,phone] of w.phones.entries()) {
        const next = w.phones[i+1], prev = w.phones[i-1];
        const acc = i === w.stress, secondary = w.secondary.includes(i);
        const cluster = !isVowel(phone) && (next && !isVowel(next) || prev && !isVowel(prev));
        const final = wi===words.length-1 && i>=w.stress;
        const n = duration(phone,acc&&!weak,weak,final,cluster);
        if (acc && !weak) accents.push(cursor+0.6*n);
        const isCoda = !next || (!isVowel(next) && !["ʁ","l"].includes(next)) || prev==="ʃ";
        const db = (weak ? -1.8 : acc ? 1 : secondary ? 0.5 : 0) + (boost[phone] ?? 0) - (reduced.has(phone) ? 3 : 0);
        add({requested:phone, phone:proxy[phone] ?? phone.toUpperCase(), acc, isCoda, db,
          onset:(i===0 || w.boundaries.includes(i)) && isVowel(phone)},n);
      }
    }
    // Accent gestures add to a phrase-wide declination. Anchor the final
    // movement to the last vowel so unvoiced codas cannot hide it.
    const end = events.findLast(e=>isVowel(e.requested)).hi;
    let ai = 0;
    for (let j=first;j<events.length;j++) {
      const e = events[j];
      e.hz = Array.from({length:e.hi-e.lo},(_,i)=>{
        const t = e.lo+i+0.5;
        while (ai+1<accents.length && t>(accents[ai]+accents[ai+1])/2) ai++;
        const accent = accents.length ? 2.1*Math.exp(-(((t-accents[ai])/9)**2)) : 0;
        const boundary = bound==="?" ? 6 : /[,;:—–]/.test(bound) ? 2 : -2.5;
        const semi = 0.4-2.5*(t-start)/(cursor-start) + accent + boundary*ease(1-(end-t)/20);
        return 220*2**(semi/12);
      });
    }
    add({phone:"SIL",requested:"SIL"},/[,;:—–]/.test(bound) ? 14 : 28);
  }
  return events;
}

function shape(phone,t) {
  const f = targets[phone];
  return f.length===3 ? f : mix(f.slice(0,3),f.slice(3),ease((t-0.25)/0.65));
}

const loci = {ç:[300,2360,3010],x:[430,1220,2380],ʁ:[420,1190,2360]};
function vowelRow(e,prev,next,frames,i) {
  const p = e.requested, n = e.hi-e.lo, age=i-e.lo+0.5, left=n-age;
  let f = shape(p,age/n), nose=0;
  for (const [other,d,edge] of [[prev,age,1],[next,left,0]]) {
    if (pause(other) || other.requested==="h" || (edge && e.onset) || (!edge && other.onset)) continue;
    const q=other.requested;
    const w=ease(1-d/Math.min(0.53*n,q==="ɐ̯" || p==="ɐ̯" ? 6 : 4));
    if (!w) continue;
    const locus = isVowel(q) ? shape(q,edge) :
      loci[q] ?? frames[edge ? other.hi-1 : other.lo].row.slice(134,137);
    f = mix(f,locus,(q==="j" ? 0.76 : 0.50)*w);
    if (nasal.has(q)) nose += w*(edge?0.25:0.46);
  }
  // A short amplitude notch provides a fresh attack at a word-initial vowel.
  const attack = e.onset ? 18*ease(1-age/2.6) : 0;
  return mouth(f,frames[i].row[140]-attack,0,nose);
}

function fricative(row, p, t) {
  // Diffuse palatal hiss vs. a back constriction with a low focus.
  // Uvular r keeps a voiced low pole and weaker turbulent upper bands.
  const [a,b,db] = {ç:[3650,6100,-34],x:[1420,2780,-33],ʁ:[1220,2380,-30]}[p];
  const peak = (f,c,w) => 1/(1+((f-c)/w)**2);
  const voiced = p==="ʁ";
  for (let j=0;j<129;j++) {
    const f=j*93.75;
    const hiss = (peak(f,a,a*0.30) + 0.37*peak(f,b,960))*f*f/(f*f+a*a*0.22);
    const buzz = voiced ? 17*peak(f,320,100)+3*peak(f,1280,140) : 0;
    row[j] = 10*Math.log10(1e-8+hiss+buzz);
  }
  row.splice(129,8,...(voiced?[0.10,0.84,1,1,1]:[1,1,1,1,1]),...loci[p]);
  row[140] = db-3*(2*t-1)**2;
}

export function planGerman(text) {
  const parts = phrases(text);
  const events = eventsFor(parts);
  const frames = articulate(events);
  for (const [k,e] of events.entries()) {
    const p=e.requested;
    for (let i=e.lo;i<e.hi;i++) {
      if (isVowel(p)) frames[i].row = vowelRow(e,events[k-1],events[k+1],frames,i);
      else if (p in loci) fricative(frames[i].row,p,(i-e.lo+0.5)/(e.hi-e.lo));
      // Relative log energy, never absolute teacher gain or pitch.
      const rule=timing[p];
      if(rule) {
        const t=2*(i-e.lo+0.5)/(e.hi-e.lo)-1;
        const delta=rule[t<0?2:3]*Math.min(1,1.5*Math.abs(t));
        frames[i].row[140]+=0.5*Math.max(-4,Math.min(4,delta));
      }
    }
  }
  return {events,frames,words:parts.flatMap(x=>x.words)};
}
