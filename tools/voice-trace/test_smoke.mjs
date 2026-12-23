#!/usr/bin/env node
// No local voice files needed. The source under test is the pinned Git revision.
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import {withSource,PIN,HISTORICAL} from "./source.mjs";
import {examples,inspectPlan,locate} from "./plan.mjs";
import {inspectFs} from "./fs01.mjs";
import {inspectDm} from "./dm02.mjs";

const flag={type:"boolean"};
const {values:{detail,full,history}}=parseArgs({options:{detail:flag,full:flag,history:flag}});
const [rise,attack,release]=examples();
const cli=(...args)=>spawnSync(process.execPath,[
  fileURLToPath(new URL("run.mjs",import.meta.url)),...args
],{encoding:"utf8"});
const probe=cli("--json",...(detail ? ["--detail"] : []));
assert.equal(probe.status,0,probe.stderr);
const {ref,cases}=JSON.parse(probe.stdout);
assert.equal(ref,PIN);
assert.equal(cases.length,3);
for(const {plan:p,dm02:d,fs01:f} of cases){
  assert.equal(p.highBandDeltaBytes.dm02,0);
  assert.equal(p.highBandDeltaSamples.dm02,0);
  assert.ok(p.highBandDeltaBytes.fs01>0 && p.highBandDeltaSamples.fs01>0);
  assert.ok(p.firstFormantControlBytes>0 && p.firstFormantControlSamples>0);
  assert.deepEqual(p.boundedHz,[]);
  assert.deepEqual(d.foldSites,["lift","tail","edge"]);
  assert.equal(Object.keys(d.stemDbfs).length,7);
  assert.ok(d.additive && d.announcer);
  assert.equal(d.clipSamples,0);
  assert.ok(d.maxAddError<1e-6);
  assert.equal(f.frames,d.frames);
  assert.ok(f.locked>0 && !f.other.length);
  assert.ok(f.desk.changed>0 && f.noLock.changed>0);
  assert.ok(f.connected.changed>0 && f.connected.outside>0 && f.breath.changed>0);
  for(const k of ["centresChanged","outsideChanged","residualRoundFailures"]) assert.equal(f.connected[k],0,k);
  assert.equal(f.breath.outsideChanged,0);
  if(detail){
    const {spectrum,sync}=f.detail;
    assert.ok(spectrum.maxProbeError<1e-6);
    assert.equal(spectrum.runs,1);
    assert.ok(spectrum.runReductionDb70to130[0]>0);
    assert.ok(Math.abs(sync.stock-sync.connected)<1e-5);
    assert.ok(sync.breath<sync.stock);
  }else assert.equal(f.detail,null);
}
assert.equal(cases[0].dm02.folds.length,0);
assert.equal(cases[0].dm02.bounded,null);
const d=cases[1].dm02;
assert.ok(d.bounded.changed>0);
assert.deepEqual(d.folds.map(e=>[e.ms,e.stage,e.actual,e.bounded]),[[110,"lift",215,420],[120,"lift",215,420]]);
assert.equal(d.folds[0].finalHz,215);
assert.equal(d.folds[0].controlHz,420);
assert.notEqual(d.folds[1].finalHz,d.folds[1].actual);
assert.deepEqual(cases[2].dm02.repeats,[{ms:90,count:4}]);
assert.deepEqual(cases[2].dm02.releases.map(e=>e.ms),[90,100,110,120]);
const marks=[{start:8,cEnd:12,end:16},{start:16,cEnd:17,end:21}];
const rows=Array.from({length:21},(_,i)=>({f0:i<11 ? 280 : 0}));
const annotated=locate(marks,rows,cases[2].dm02);
assert.deepEqual(annotated.map(m=>[m.mora,m.leadingVoicedMs,m.repeatStarts]),[[1,30,1],[2,0,0]]);
console.log("PASS   same plan, F1 control, pitch folding, repeated oral release, 7 tracks, FS01 invariants");
if(detail) console.log("PASS   independent harmonic reconstruction and residual modulation");

await withSource(PIN,async api=>{
  const f=rise.frames.find(Boolean);
  const plan=[null,{...f,hz:450},null,null];
  const before=structuredClone(plan);
  const limited=await inspectPlan(api,plan,{announcer:false,detail});
  assert.deepEqual(plan,before);
  assert.deepEqual(limited.plan.boundedHz,[{ms:10,hz:450,encoded:420}]);
  assert.equal(limited.dm02.announcer,false);
  if(detail){
    assert.equal(limited.fs01.detail.spectrum,null);
    assert.equal(limited.fs01.detail.sync,null);
  }
  const empty=await inspectPlan(api,[null,null,null]);
  assert.equal(empty.dm02.releases.length,0);
  assert.equal(empty.fs01.locked,0);
  assert.equal(empty.fs01.connected.changed,0);
  assert.equal(empty.plan.firstFormantControlBytes,0);
  const a=api.score.encode8(attack.frames).bytes;
  const b=Buffer.from(api.desk.encode132(release.frames));
  const saved=[Buffer.from(a),Buffer.from(b)];
  await inspectDm(api,a);
  inspectFs(api,b);
  assert.deepEqual([a,b],saved);
  await assert.rejects(inspectDm(api,a.subarray(0,-1)));
  assert.throws(()=>inspectFs(api,b.subarray(0,-1)));
  await assert.rejects(inspectPlan(api,[]));
  await assert.rejects(inspectPlan(api,[{hz:250,row:[]}]));
  await assert.rejects(inspectPlan(api,Array(3001).fill(null)));
  await assert.rejects(inspectDm({...api,dmSource:""},a),/未対応/);
  assert.throws(()=>inspectFs({...api,fsSource:""},b),/未検査/);
  assert.notEqual(cli("--request","file").status,0);
  assert.notEqual(cli("--dm02","A","--fs01","B").status,0);
  console.log("PASS   plan limits, silence, short spans, immutable inputs, malformed data, unknown probes");
  if(full) api.checkReference();
});
if(history) await withSource(HISTORICAL,async api=>{
  const old=await inspectPlan(api,attack.frames);
  assert.deepEqual(old.dm02.foldSites,["rescue","lift","tail","edge"]);
  assert.equal(old.dm02.announcer,false);
  assert.equal(old.fs01.connected,null);
  assert.equal(old.fs01.breath,null);
  console.log("PASS   historical DM02 and FS01, missing controls reported separately");
});
