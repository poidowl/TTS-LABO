// Run in a Summit checkout (63e868493b84eabe2100bfb9f2ea10d3a38816ac)
// Copy this file to concepts/astra/phase-smoothing/ and run with Node.
// JSON lines on stdout. Diagnostic axes only. No media written.
// Sentence set from neon/solo02_kawaii/audit_summit_13.mjs.
import {synthSolo02} from '../../../src/engines/solo02.mjs';
import {renderKoe1Crystal48k as play} from '../../../neon/solo02_kawaii/crystal_koe1_renderer.mjs';
import {evaluateYataEarFalsifiers as test} from '../../../src/yata_ear_bridge.mjs';
import {measureAirCaress1D as air} from '../../../src/air_caress.mjs';
import assert from 'node:assert/strict';
const sentences=[
  ["00", "あしたの、ちゃいろい、そら。"],
  ["01", "おまちください。"],
  ["02", "あかいりんごを、たべよう。"],
  ["03", "まだかな、もういいよ。"],
  ["04", "うみのむこうに、ふねがみえる。"],
  ["05", "まあるい、おつきさま。"],
  ["06", "あおいえのぐで、かこう。"],
  ["07", "きょうも、えがおで、いこう。"],
  ["08", "おはよう、いいあさだね。"],
  ["09", "つぎのおだいは、こちらです。"],
  ["10", "ここからは、わたしが、ごあんないします。"],
  ["11", "それでは、またあした、あいましょう。"],
  ["L2", "ねえねえ、きょおの、はいしん、たのしみだね。"],
];
const phases=new Set();
let voiced=0;
for(const [id,t] of sentences){
 const b=synthSolo02(t).koe;
 for(let i=16;i<b.length;i+=52)if(b[i]+b[i+1]){voiced++;phases.add(b.slice(i+32,i+40).join(','))}
 for(const [driftDepth,phaseDriftHz] of [[1.85,42],[.6,24],[0,0],[.6,42]]){
 const {samples:x,sr}=play(b,{driftDepth,phaseDriftHz});
 const y=test(x,sr),a=air(x,sr);
 const f=y.falsifiers.filter(v=>/^F(79|91)_/.test(v.id));assert.equal(f.length,2);assert(f.every(v=>v.observed));
 console.log(JSON.stringify({id,driftDepth,phaseDriftHz,a:a.caressScorePct,click:a.electricClickFlag,n:y.triggeredCount,f:f.map(v=>[v.triggered,v.score,v.evidence])}));
 }}
console.error(voiced,phases);
