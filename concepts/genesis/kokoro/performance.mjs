// DM02 performance: existing symbolic Neon gestures and accent-phrase nodes.
// No microphone, fitted body, pitch observations or measured acting scales.
import { DM02_GESTURES } from "../../akina/neon/codec.mjs";
import { CONS_MS, VOICELESS, buildApPitchNodes } from "../../akina/neon/resolver.mjs";

const core = s => ["a","i","u","e","o","N"].includes(s);
const centres = {cl: 10};
for (const s of Object.keys(DM02_GESTURES))
  centres[s] = Math.max(2, Math.round((CONS_MS[s] ?? 85) / 10));

function performance(events) {
  const frames = [], syllables = [];
  let onset = [];
  for (const e of events) {
    if (e.symbol !== e.requested) throw Error("Missing exact phone");
    onset.push(e);
    if (core(e.symbol) || e.symbol === "cl") {
      syllables.push({phones:onset, kana:e.kana, acc:e.acc});
      onset = [];
    }
  }
  if (onset.length) throw Error("Incomplete onset");
  const phrases = [[]];
  for (const [i,m] of syllables.entries()) {
    phrases.at(-1).push(m);
    if (i+2 < syllables.length && ["が","を","に","で","と","も","の"].includes(m.kana))
      phrases.push([]);
  }
  const group = events[0].group, question=events[0].mode==="rise";
  const top = group===0 ? 354 : 300-((group*11)%24);
  let cm=0;
  for (const [i,ap] of phrases.entries()) {
    const nodes = buildApPitchNodes(ap,Math.max(240,top-i*26),syllables.length,i===phrases.length-1,{isQuestion:question});
    for (const [j,m] of ap.entries()) {
      const first=m.phones[0].lo, count=m.phones.at(-1).hi-first;
      const t=cm/Math.max(1,syllables.length-1);
      const level=-26.2-i*1.5-8.2*t**1.12+2.8*Math.sin(Math.PI*t**0.72);
      for (const e of m.phones) {
        const s=e.symbol, g=DM02_GESTURES[s];
        if (!g && s!=="cl") throw Error("Unknown DM02 gesture");
        for (let f=e.lo; f<e.hi; f++) {

          const u=(f-first+0.5)/count;
          const hz=nodes[j]+(nodes[j+1]-nodes[j])*u;
          const row=Array(141).fill(0);
          if (s==="cl") { row[140]=-96; frames.push({row,hz}); continue; }
          row[129]=Number(VOICELESS.has(s));
          row.splice(134,6,g.f1,g.f2,g.f3,g.nasal,g.constr,g.place);
          row[140]=row[129] ? -44.2 : level;
          frames.push({row,hz});
        }
      }
      cm++;
    }
  }
  return frames;
}

export function performanceVoice() {
  return {
    model:{version:1,hop_ms:10,performance,
      U:{centres,effects:{},short:19,long:26},
      A:{symbolic:true,targets:{...DM02_GESTURES,cl:true},pairs:{},counts:{}},
      P:{modes:{pooled:true,rise:true}}},
    unit:{height:2,level:3,logLength:Math.log(1.2),slope:4,bow:1,phraseMs:1300,longMs:260,shortMs:190}
  };
}
