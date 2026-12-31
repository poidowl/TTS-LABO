import test from "node:test";
import assert from "node:assert/strict";
import {articulate} from "../concepts/genesis/english/instrument.mjs";
import {englishScore} from "../concepts/genesis/english/score.mjs";
import {renderDialogue} from "../concepts/genesis/english/dialogue.mjs";
import {learnContrast,applyContrast,validateContrast} from "../concepts/genesis/english/contrast.mjs";

function recorded(tract=1, channel=false, count=12, lift=0) {
  const phones={};
  for (const [index,key] of "AA1 AE1 AO1 AH1 EH1 IH1 IY1 OW1 UW1 M N R T".split(" ").entries()) {
    const e={phone:key.replace(/1$/,""),stress:key.endsWith("1") ? 1:null,
      lo:0,hi:7,hz:Array(7).fill(180)};
    const rows=articulate([e],{tract}).map(({row})=>row.slice(0,134).map((v,j)=>
      j>=129 ? v : Math.max(-68,v)+(channel ? 0.06*j-index/2:0)+(key==="N" && j===4 ? lift:0)));
    phones[key]={n:count,rows};
  }
  return {version:"en-1",phones};
}
test("Vowel differences recover the sign of a tract change without a pitch or reader label",()=>{
  const table=learnContrast([recorded(1.08),recorded(0.94)]);
  for (const [i,scale] of [1.08,0.94].entries())
    assert.ok(Math.abs(table.fits[i].scale-scale)<=0.01);
  assert.equal(table.phones.N.readers,2);
  assert.equal(table.phones.N.n,24);
  assert.equal(table.phones.T,undefined);
});
test("A channel curve and per-phone level offsets cancel before transfer",()=>{
  const [x,y]=[false,true].map(c=>learnContrast([recorded(1,c,12,8)]));
  assert.equal(x.fits[0].scale,1);
  assert.deepEqual(x.phones,y.phones);
  for (const [key,{db}] of Object.entries(x.phones))
    if (key!=="N") assert.ok(db.every(z=>z===0));
  const both=learnContrast([recorded(1,false,12,8),recorded(1,false,120,0)]);
  assert.ok(Math.abs(2*both.phones.N.db[4]-x.phones.N.db[4])<=0.00011);
});
test("A contrast changes only supported bands and keeps each original frame clock and budget",()=>{
  const contrast=learnContrast([recorded(1,false,12,15)]);
  for(const tract of [0.75,1,1.3]){
    const a=englishScore("No, thanks!",{tract});
    const b=englishScore("No, thanks!",{tract,contrast});
    let touched=false;
    assert.equal(a.frames.length,b.frames.length);
    for(const e of b.events){
      for(let i=e.lo;i<e.hi;i++){
        const x=a.frames[i],y=b.frames[i];
        if (e.phone!=="N") {
          assert.deepEqual(x,y);
          continue;
        }
        assert.equal(x.hz,y.hz);
        assert.deepEqual(x.row.slice(75),y.row.slice(75));
        for(let j=0;j<75;j++) {
          const difference=Math.abs(x.row[j]-y.row[j]);
          assert.ok(difference<=10+1e-10);
          touched ||= difference>1;
        }
      }
    }
    assert.ok(touched);
    assert.ok(b.events.some(e=>e.contrast?.peakDb>1));
  }
});
test("Reject missing evidence and corrupt contrasts before mutating any score",()=>{
  assert.throws(()=>learnContrast([recorded(1,false,2)]),/five vowel/);
  const laws=recorded();
  for(const p of Object.values(laws.phones)) p.rows.forEach(r=>r.fill(-25,0,129));
  assert.throws(()=>learnContrast([laws]),/matching vowel/);
  const contrast=learnContrast([recorded(1,false,12,8)]);
  validateContrast(contrast);
  assert.throws(()=>englishScore("Hello",{laws,contrast}),/Absolute/);
  const {frames,events}=englishScore("No.");
  const expected=structuredClone(frames);
  contrast.phones.UW1.db[5]=Infinity;
  assert.throws(()=>applyContrast(events,frames,contrast),/UW1/);
  assert.deepEqual(frames,expected);
});
test("Both dialogue voices can use the same contrast without changing the script or order",()=>{
  const lines=[{speaker:"A",text:"No."},{speaker:"B",text:"No?"}];
  const x=renderDialogue(lines);
  const y=renderDialogue(lines,{contrast:learnContrast([recorded(1,false,12,10)])});
  // The only permitted difference in the plans is the new per-phone
  // evidence for the spectral correction. Timing must be bit-identical.
  const traced=structuredClone(y.turns);
  for (const t of traced) {
    const nasal=t.words[0].timing[0];
    assert.equal(nasal.phone,"N");
    assert.equal(nasal.contrast.n,12);
    assert.ok(nasal.contrast.peakDb>0);
    for (const word of t.words) for (const event of word.timing) delete event.contrast;
  }
  assert.deepEqual(x.turns,traced);
  for(const t of y.turns) {
    const lo=t.startMs*48,hi=t.endMs*48;
    assert.ok(x.audio.subarray(lo,hi).some((v,i)=>v!==y.audio[lo+i]));
  }
});

function moving(channel) {
  const data=recorded(1,channel);
  const frication=articulate([{phone:"S",stress:null,lo:0,hi:7,hz:Array(7).fill(180)}]);
  data.phones.S={n:18,rows:frication.map(({row})=>row.slice(0,134).map((v,j)=>
    j>=129 ? v : Math.max(-68,v)+(channel ? 0.06*j-4 : 0)))};
  for (const key of ["N","S","OW1"])
    data.phones[key].rows.forEach((row,i)=>{row[11]+=2*(i-3);});
  return data;
}

test("A changing contrast keeps intra-phone direction, cancels common channel colour and leaves stops alone",()=>{
  const [a,b]=[false,true].map(c=>learnContrast([moving(c)],{contour:true}));
  assert.deepEqual(a.phones,b.phones);
  assert.equal(a.phones.S.motion.length,7);
  assert.equal(a.phones.T,undefined);
  assert.ok(a.phones.N.motion[0][11]<0 && a.phones.N.motion[6][11]>0);
  assert.equal(a.phones.N.support,0.5);
  for (const tract of [0.75,1,1.3]) {
    const ref=englishScore("No, stop.",{tract});
    const moved=englishScore("No, stop.",{contrast:a,tract});
    assert.deepEqual(moved.phrases,ref.phrases);
    const active=[];
    for (const [k,e] of moved.events.entries()) {
      const {contrast,...unchanged}=e;
      assert.deepEqual(unchanged,ref.events[k]);
      if (contrast) {
        assert.ok(contrast.contour && contrast.peakDb>0 && contrast.peakDb<=10);
        active.push(e.phone);
      }
      for (let i=e.lo;i<e.hi;i++) {
        const x=ref.frames[i],y=moved.frames[i];
        if (!contrast) {assert.deepEqual(x,y);continue;}
        assert.equal(x.hz,y.hz);
        assert.deepEqual(x.row.slice(75),y.row.slice(75));
        assert.ok(y.row.every((v,j)=>Number.isFinite(v) && Math.abs(v-x.row[j])<=10+1e-10));
      }
    }
    assert.deepEqual(active,["N","OW","S","AA"]);
  }
});

test("A contour is indivisible and cannot double-count a movement model",()=>{
  const a=learnContrast([moving(false)],{contour:true});
  assert.throws(()=>englishScore("No.",{contrast:a,movement:moving(false)}),/already includes/);
  const b=structuredClone(a);
  b.phones.N.motion[3][0]=Infinity;
  assert.throws(()=>validateContrast(b),/Invalid English contour/);
  for (const key of ["support","motion"]) {
    const t=structuredClone(a);
    delete t.phones.N[key];
    assert.throws(()=>validateContrast(t),/Invalid English contour/);
  }
  const t=structuredClone(a);
  delete t.contour;
  assert.throws(()=>validateContrast(t),/Invalid English/);
});
