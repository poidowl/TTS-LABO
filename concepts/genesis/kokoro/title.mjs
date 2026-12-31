// The caption is already cleared for air. Require its unique spelling in
// the independently approved reading before replacing any part of it.
import {source, compileLine} from "./station-score.mjs";
import {planEnglish} from "../english/prosody.mjs";
import {articulate} from "../english/instrument.mjs";
import {planGerman} from "../german/plan.mjs";
import {fitSpeaker, project} from "../shared/profile.mjs";
import {resonance,applyResonance} from "./resonance.mjs";
import {encode132} from "../algebra/desk-engine.mjs";
import render from "../on_air/render-connected.cjs";

const letters = "エー ビー シー ディー イー エフ ジー エイチ アイ ジェー ケー エル エム エヌ オー ピー キュー アール エス ティー ユー ブイ ダブリュー エックス ワイ ゼット".split(" ");
function locate(caption, names) {
  const matches = [...caption.matchAll(/(?<![A-Za-z0-9])([A-Za-z]+(?: +[A-Za-z]+)*) *[:：] *([A-Za-z]+(?: +[A-Za-z]+)*)(?![A-Za-z0-9])/g)];
  if (matches.length !== 1) return;
  const [,en,de] = matches[0];
  if (!/\b(?:von|der|die|das|den|dem|des|und|ein|eine|im|am|zu|zum|zur|mit|auf|aus|ist|durch|fuer)\b/i.test(de)) return;
  const spelling = (en+de).replaceAll(" ","").toUpperCase().split("").map(c=>letters[c.charCodeAt(0)-65]).join("");
  const all = names.join("");
  const start = all.indexOf(spelling), end = start+spelling.length;
  if (start < 0 || start !== all.lastIndexOf(spelling)) return;
  const offsets = [0];
  for (const name of names) offsets.push(offsets.at(-1)+name.length);
  const lo=offsets.indexOf(start), hi=offsets.indexOf(end);
  if (lo<0 || hi<=lo) return;
  return {lo,hi,en:en===en.toUpperCase()?en.toLowerCase():en,de};
}

// Shape IDs are for the canvas only. The acoustic score retains every
// requested phone (including non-Japanese codas, clusters and stress).
const shapes = ["SIL","AA AE AH AY AW a aː ɐ ɐ̯ aɪ aʊ","IY IH Y i iː ɪ j","UH UW u uː ʊ y yː ʏ",
  "EH EY ER e eː ɛ ɛː ə","OW AO OY ɔ o oː œ ø øː ɔʏ","M B P m b p","F V f v","W","S Z s z",
  "SH CH JH ZH ʃ ç","T D N TH DH t d n","L R l ʁ"];
function shape(phone) {
  const index=shapes.findIndex(group=>group.split(" ").includes(phone));
  return index<0 ? 1 : index;
}

export function renderTitle(request, caption, voice) {
  if (Object.keys(request).some(k=>!["text","moras"].includes(k))) return;
  const {text,moras}=request;
  const where=locate(caption,moras);
  if (!where) return;
  const {lo,hi,en,de}=where;
  const expected=source(text,moras), bytes=Buffer.from(text);
  const {profile}=fitSpeaker([{lang:"ja",laws:voice.model}]);
  const colour=resonance(voice.model);
  const english=planEnglish(en,{pitch:220,style:"conversational"});
  english.frames=articulate(english.events);
  const german=planGerman(de);
  const frames=[], marks=[], phones=[];
  function japanese(first,last,from,to) {
    if (first===last) return;
    const part=compileLine({text:bytes.subarray(from,to).toString(),moras:moras.slice(first,last)},voice,"fs01",last<moras.length);
    const offset=frames.length;
    for (const m of part.marks) marks.push({...m,from:m.from+from,to:m.to+from,
      start:m.start+offset,cEnd:m.cEnd+offset,centre:m.centre+offset,end:m.end+offset});
    frames.push(...part.score.frames);
  }
  japanese(0,lo,0,expected[lo].from);
  if (!frames.length) frames.push(null);
  for (const score of [english,german]) {
    const offset=frames.length;
    for (const e of score.events) phones.push({phone:e.requested??e.phone,start:offset+e.lo,end:offset+e.hi});
    frames.push(...(colour ? applyResonance(score,profile,colour) : project(score.frames,profile)));
  }
  // Split phone spans only for the caption clock. All subspans retain
  // the same mouth shape. Count, UTF-8 boundaries and audio are unchanged.
  const n=hi-lo, begin=phones[0].start, length=frames.length-begin;
  if (phones.length>n || n>length) return;
  let index=lo;
  for (const [i,p] of phones.entries()) {
    const remain=phones.length-i-1;
    const next=Math.min(hi-remain,index+p.end-p.start,Math.max(index+1,
      hi-(frames.length-p.end),lo+Math.round(n*(p.end-begin)/length)));
    for(let j=index;j<next;j++) {
      const cut=k=>p.start+Math.floor((k-index)*(p.end-p.start)/(next-index));
      marks.push({...expected[j],start:cut(j),end:cut(j+1),cEnd:0,centre:shape(p.phone)});
    }
    index=next;
  }
  japanese(hi,moras.length,expected[hi-1].to,bytes.length);
  if (hi===moras.length) frames.push(null);
  if (frames.length>3000 || marks.length!==moras.length) return;
  const pcm=render(Buffer.from(encode132(frames)));
  if (pcm.length!==480*frames.length || !pcm.every(Number.isFinite) || !pcm.some(x=>x)) return;
  return {pcm,marks,phones};
}

// Separate packet type for dictionary spans. A legacy station calls only
// renderTitle, so either side of a rolling update remains usable.
import {hasEnglishWord} from "../english/words.mjs";

export function dictionarySpans(caption,names) {
  const text=caption.replace(/[Ａ-Ｚａ-ｚ０-９＿]/gu,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0));
  const tokens=[];
  for(const m of text.matchAll(/[\p{Script=Latin}\p{M}\d_]+(?:['’][\p{Script=Latin}\p{M}\d_]+)*/gu)) {
    const key=m[0].toLowerCase().replaceAll("’","'");
    if(!/^[a-z]+(?:'[a-z]+)*$/.test(key)) continue;
    // manzai_guard.tts_reading uses one alias among the current dictionary.
    const spelling=key==="three"?"スリー":Array.from(key.replaceAll("'",""),c=>letters[c.charCodeAt(0)-97]).join("");
    tokens.push({key,spelling});
  }
  if(!tokens.some(t=>hasEnglishWord(t.key))) return [];
  const all=names.join(""), boundary=new Map([[0,0]]);
  let end=0;
  names.forEach((v,i)=>boundary.set(end+=v.length,i+1));
  // Repeated words are matched in order. Do not take an ambiguous
  // occurrence from Japanese text or from inside an unknown spelling.
  const matches=new Map(), occupied=new Set();
  // Reserve longer spellings first, including unknowns (e.g. helloX).
  for(const {spelling} of [...tokens].sort((a,b)=>b.spelling.length-a.spelling.length)) {
    if(matches.has(spelling)) continue;
    const spans=[];
    for(let i=all.indexOf(spelling);i>=0;i=all.indexOf(spelling,i+1)) {
      const lo=boundary.get(i),hi=boundary.get(i+spelling.length);
      if(lo!==undefined && hi!==undefined && !names.slice(lo,hi).some((_,j)=>occupied.has(lo+j))) spans.push({lo,hi});
    }
    if(spans.length===tokens.filter(t=>t.spelling===spelling).length) matches.set(spelling,spans);
    for(const {lo,hi} of spans) for(let i=lo;i<hi;i++) occupied.add(i);
  }
  const result=[];
  let last=0;
  for(const {key,spelling} of tokens) {
    const span=matches.get(spelling)?.shift();
    if(!span) continue;
    if(span.lo<last) return [];
    last=span.hi;
    if(hasEnglishWord(key)) result.push({...span,key});
  }
  return result;
}

export function renderWords(request,caption,voice) {
  if(Object.keys(request).some(k=>!["text","moras"].includes(k))) return;
  const {text,moras}=request, hits=dictionarySpans(caption,moras);
  if(!hits.length) return;
  const expected=source(text,moras), bytes=Buffer.from(text);
  const {profile}=fitSpeaker([{lang:"ja",laws:voice.model}]);
  const colour=resonance(voice.model);
  const frames=[], marks=[], phones=[];
  let cursor=0;
  function japanese(to) {
    if(cursor===to) return;
    const from=cursor===0?0:expected[cursor-1].to;
    const end=to===moras.length?bytes.length:expected[to].from;
    const part=compileLine({text:bytes.subarray(from,end).toString(),moras:moras.slice(cursor,to)},voice,"fs01",to<moras.length);
    const offset=frames.length;
    for(const m of part.marks) marks.push({...m,from:m.from+from,to:m.to+from,
      start:m.start+offset,cEnd:m.cEnd+offset,centre:m.centre+offset,end:m.end+offset});
    frames.push(...part.score.frames);
  }
  for(let k=0;k<hits.length;) {
    const run=[hits[k++]];
    japanese(run[0].lo);
    if(!frames.length) frames.push(null);
    while(k<hits.length && hits[k].lo===run.at(-1).hi &&
      expected[hits[k].lo].group===expected[hits[k].lo-1].group) run.push(hits[k++]);
    const plan=planEnglish(run.map(h=>h.key).join(" "),{pitch:220,style:"conversational",strict:true});
    plan.frames=articulate(plan.events);
    const audio=colour?applyResonance(plan,profile,colour):project(plan.frames,profile);
    for(const [wi,{lo,hi}] of run.entries()) {
      const word=plan.words[wi], offset=frames.length-word.lo;
      const events=plan.events.filter(e=>e.wordIndex===wi);
      if(!events.length || events.length>hi-lo || hi-lo>word.hi-word.lo) return;
      let j=lo;
      for(const [i,e] of events.entries()) {
        const start=offset+e.lo,end=offset+e.hi;
        phones.push({phone:e.phone,start,end});
        const next=Math.min(hi-(events.length-i-1),j+end-start,Math.max(j+1,
          hi-(word.hi-e.hi),lo+Math.round((hi-lo)*(e.hi-word.lo)/(word.hi-word.lo))));
        const cut=t=>start+Math.floor((t-j)*(end-start)/(next-j));
        for(let t=j;t<next;t++) marks.push({...expected[t],start:cut(t),end:cut(t+1),cEnd:0,centre:shape(e.phone)});
        j=next;
      }
      frames.push(...audio.slice(word.lo,word.hi));
      cursor=hi;
    }
    if(k<hits.length && cursor===hits[k].lo) frames.push(...Array(8).fill(null));
  }
  japanese(moras.length);
  if(cursor===moras.length) frames.push(null);
  if(frames.length>3000 || marks.length!==moras.length) return;
  const pcm=render(Buffer.from(encode132(frames)));
  if(pcm.length!==480*frames.length || !pcm.every(Number.isFinite) || !pcm.some(x=>x)) return;
  return {pcm,marks,phones,english:true};
}
