// Locate the existing MIMI_01 SOLO flags in the rendered phone plan.
// A 5 ms peak window can overlap two sounds. Label by its midpoint, and
// report distance to the boundary. A flag alone is not evidence of a click.
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {parseCMU,parseSpelling} from "../words.mjs";
import {renderDialogue} from "../dialogue.mjs";
import {speakEnglish} from "../speak.mjs";
import {scenes} from "../scenes.mjs";
import {evaluateMimi01} from "../../../../src/mimi_audit.mjs";

const [root,context]=process.argv.slice(2);
const read=name=>readFileSync(join(root,name),"utf8");
const common={dictionary:parseCMU(read("cmudict.dict")),
  spelling:parseSpelling(JSON.parse(read("reader-all.json")))};
const settings={
  A:{...common,contrast:JSON.parse(read("contrast.json"))},
  B:{...common,contrast:JSON.parse(readFileSync(context,"utf8")),
    rhythm:JSON.parse(read("clocks/clock-12.json"))}
};

function peaks(audio,parts) {
  const {events}=evaluateMimi01(audio,48000).rules.SOLO;
  return events.map(({peakMs,startMs,endMs,violationDb,highDbfs,baselineDbfs})=>{
    const t=peakMs+2.5;
    const i=parts.findIndex(p=>p.startMs<=t && p.endMs>t);
    const cell=j=>parts[j]?.phone||"#";
    return {peakMs,startMs,endMs,violationDb,highDbfs,baselineDbfs,
      phone:i<0?"#":cell(i),word:parts[i]?.word,
      atEdge:i<0?null:Math.min(t-parts[i].startMs,parts[i].endMs-t),
      triple:i<0?null:[cell(i-1),cell(i),cell(i+1)]};
  });
}

const report={fixed:[],radio:[]};
for (const pitch of [310,110,145,202]) {
  for (const [side,options] of Object.entries(settings)) {
    const {audio,events,words}=speakEnglish("We found the missing key.",{...options,pitch});
    const parts=events.map(p=>({phone:p.phone,word:words[p.wordIndex]?.word,startMs:p.lo*10,endMs:p.hi*10}));
    report.fixed.push({pitch,side,events:peaks(audio,parts)});
  }
}
for (const {id,lines} of scenes) {
  for (const [side,options] of Object.entries(settings)) {
    const {audio,turns}=renderDialogue(lines,options);
    const parts=turns.flatMap(t=>t.words.flatMap(w=>w.timing.map(e=>({...e,word:w.word}))));
    report.radio.push({id,side,sec:audio.length/48000,events:peaks(audio,parts)});
  }
}
console.log(JSON.stringify(report));
