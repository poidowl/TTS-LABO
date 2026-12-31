// Apply the repository's existing diagnostic checks to edge cases.
// The all-aperiodic control exercises the noise branch, not human whisper.
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {strict as assert} from "node:assert";
import {englishScore} from "../score.mjs";
import {parseCMU,parseSpelling} from "../words.mjs";
import {speakEnglish} from "../speak.mjs";
import {encode132} from "../../algebra/desk-engine.mjs";
import sparkless from "../../on_air/sparkless.cjs";
import {evaluateUnifiedGate} from "../../../../src/unified_gate.mjs";

const [root,context]=process.argv.slice(2);
const read=name=>readFileSync(join(root,name),"utf8");
const options={dictionary:parseCMU(read("cmudict.dict")),
  spelling:parseSpelling(JSON.parse(read("reader-all.json")))};
const previous={contrast:JSON.parse(read("contrast.json"))};
const connected={contrast:JSON.parse(readFileSync(context,"utf8")),
  rhythm:JSON.parse(read("clocks/clock-12.json"))};
const cases=[
  ["high","We found the missing key.",{pitch:310}],
  ["low","We found the missing key.",{pitch:110}],
  ["aperiodic","Leave it here, just for a moment.",{}],
  ["stops","Please pack the black backpack.",{}],
  ["long","Please stay here with me.",{speed:0.6}],
  ["question","Are you going to be there?",{}],
];
const report={};
for (const [id,text,settings] of cases) {
  const pair=report[id]={};
  for (const [side,table] of Object.entries({previous,connected})) {
    const params={...options,...settings,...table};
    let audio;
    if (id==="aperiodic") {
      const {frames}=englishScore(text,params);
      for (const frame of frames) if (frame) frame.row.fill(1,129,134);
      audio=sparkless(encode132(frames), {glottalDepth:0,plosiveGuard:false,residualScale:1});
    } else {
      audio=speakEnglish(text,params).audio;
    }
    const peak=audio.reduce((v,x)=>Math.max(v,Math.abs(x)),0);
    assert(peak>0 && peak<1);
    const {checks,passedCount}=evaluateUnifiedGate(audio,48000);
    pair[side]={peak,duration:audio.length/48000,passedCount,
      checks:Object.fromEntries(checks.map(({id,pass,value})=>[id,{pass,value}]))};
  }
}
console.log(JSON.stringify(report,null,2));
