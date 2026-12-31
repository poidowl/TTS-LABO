import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync, readFileSync, rmSync, symlinkSync, existsSync, mkdirSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {demoModel} from "../concepts/genesis/shared/demo-model.mjs";
import {languages, plan, reference} from "../concepts/genesis/shared/languages.mjs";
import {fitSpeaker, neutral, project, validate} from "../concepts/genesis/shared/profile.mjs";
import {artificial, exampleSpeaker, speak} from "../concepts/genesis/shared/voice.mjs";

const close = (x,y) => assert.ok(Math.abs(x-y) < 1e-9, x+" vs "+y);
const profile = source => fitSpeaker([source]).profile;
const native = (lang,text) => plan(lang,text).events.map(e=>e.phone);

test("native symbols, stress and marked reductions survive the plan",()=>{
  const ca=native("ca","Bon Nadal i feliç any nou!");
  for (const k of ["O","@","D","lc","ny","w"]) assert.ok(ca.includes(k));
  const es=native("es","La niña juega con el perro.");
  for (const k of ["l","ny","x","r"]) assert.ok(es.includes(k));
  assert.equal(es.filter(k=>k==="r").length,3);
  assert.ok(plan("es").events.some(e=>e.stress===true));
  assert.ok(native("en","Thank you.").includes("TH"));
  assert.ok(native("en").includes("IH0"));
  assert.ok(native("ja","がっこう。").includes("cl"));
  assert.notDeepEqual(reference("es","u"),reference("ja","u"));
  assert.notDeepEqual(reference("ca","@"),reference("ca","a"));
  assert.notDeepEqual(reference("en","AH0"),reference("en","AH1"));
});

test("cross all 16 directions, compare invariant plan and encoded speech",()=>{
  for(const dest of languages) {
    const score=plan(dest), original=structuredClone(score);
    const base=speak(dest,undefined,neutral());
    for (const src of languages) {
      const p=profile(artificial(src));
      const frames=project(score.frames,p);
      let changed=false;
      for (const [i,f] of frames.entries()) {
        const plain=original.frames[i];
        if (!plain) {assert.equal(f,null); continue;}
        close(f.hz/plain.hz,p.baseHz/220);
        assert.deepEqual(f.row.slice(134),plain.row.slice(134));
        if (plain.row[129]===1) assert.deepEqual(f.row,plain.row);
        if (f.row[0]!==plain.row[0]) changed=true;
      }
      assert.ok(changed);
      const {trace,bytes}=speak(dest,undefined,p);
      assert.deepEqual(trace.events,base.trace.events);
      assert.equal(trace.frames*960+44,bytes.length);
      assert.equal(trace.clipped,0);
      assert.notDeepEqual(bytes,base.bytes);
    }
    assert.deepEqual(score,original);
  }
});

test("an en-1 table has no register, a JA v1 score carries semitones, timing stays local",()=>{
  const ja=demoModel();
  ja.moraPlan={version:1,weights:[]};
  ja.P.base[0]=3;
  const p=profile({lang:"ja",laws:ja});
  close(p.baseHz,220*2**.25);
  assert.deepEqual(p.colour,neutral().colour);
  ja.U.centres.a=99;
  ja.P.modes={};
  assert.deepEqual(profile({lang:"ja",laws:ja}),p);
  const en=artificial("en");
  const laws={version:"en-1",phones:en.laws.phones};
  const v=profile({lang:"en",laws});
  assert.equal(v.baseHz,null);
  assert.ok(speak("ca",undefined,v).trace.usedFallback);
  assert.throws(()=>profile({lang:"ca",laws}));
  const both=fitSpeaker([{lang:"ja",laws:ja},{lang:"en",laws}]);
  close(both.profile.baseHz,p.baseHz);
  assert.deepEqual(Object.keys(both.profile).sort(),["air","baseHz","colour"]);
});

test("gain and one corrupted vowel leave the common effect intact",()=>{
  const s=artificial("ca"), orig=profile(s);
  for (const [k,target] of Object.entries(s.laws.phones)) {
    target.n=k==="a"?99999:1;
    for (const row of target.rows) for (let i=0;i<129;i++) row[i]+=k==="a"?i/5:17;
  }
  profile(s).colour.forEach((c,i)=>close(c,orig.colour[i]));
});

test("matched control cancels shared coloration and relative register",()=>{
  const s=artificial("ja"), control=structuredClone(s.laws);
  control.baseHz=245;
  const p=profile({...s,control,registerControl:control});
  assert.deepEqual(p.colour,neutral().colour);
  assert.deepEqual(p.air,neutral().air);
  close(p.baseHz,176);
  control.baseHz=null;
  assert.equal(profile({...s,registerControl:control}).baseHz,null);
  assert.throws(()=>profile({...s,control:artificial("ca").laws}));
  delete control.phones.a;
  assert.deepEqual(fitSpeaker([{...s,control}]).audit[0].missing,["a"]);
});

test("four sources agree on a planted effect but a channel can masquerade as speaker",()=>{
  const p=exampleSpeaker().profile;
  for (const lang of languages) {
    const s=artificial(lang);
    profile(s).colour.forEach((c,i)=>close(c,p.colour[i]));
    for (const t of Object.values(s.laws.phones)) for (const row of t.rows)
      for (let j=0;j<129;j++) row[j]+=2*Math.cos(Math.PI*(j+.5)/129);
    close(profile(s).colour[0],p.colour[0]+2);
  }
});

test("reject mismatched tags, malformed data, sparse or duplicate sources",()=>{
  const s=artificial("en");
  assert.throws(()=>profile({...s,lang:"es"}));
  assert.throws(()=>fitSpeaker([s,s]));
  assert.throws(()=>validate({...neutral(),lang:"en"}));
  assert.throws(()=>validate({...neutral(),baseHz:Infinity}));
  assert.throws(()=>validate({...neutral(),air:[1]}));
  const broken=structuredClone(s);
  broken.laws.phones.AA1.rows[0][2]=null;
  assert.throws(()=>profile(broken));
  const v=s.laws.phones.AH0;
  s.laws.phones={AH0:v,AH1:v,AH2:v};
  assert.throws(()=>profile(s),/three distinct/);
  assert.throws(()=>plan("zz","test"));
});

test("CLI emits a replayable voice outside Git and refuses overwrites",t=>{
  const tmp=mkdtempSync(join(tmpdir(),"shared-"));
  t.after(()=>rmSync(tmp,{recursive:true,force:true}));
  const run=(...args)=>spawnSync(process.execPath,["concepts/genesis/shared/cli.mjs",...args],{encoding:"utf8"});
  const a=join(tmp,"one"), b=join(tmp,"two");
  const generate=()=>run("--demo","--lang","es","--out",a);
  assert.equal(generate().status,0);
  assert.notEqual(generate().status,0);
  assert.equal(run("--voice",join(a,"voice.json"),"--lang","es","--out",b).status,0);
  assert.deepEqual(readFileSync(join(a,"es.wav")),readFileSync(join(b,"es.wav")));
  // The downloadable lab also runs this test outside a Git checkout.
  // Make a disposable repository marker and enter it through a symlink.
  const repo=join(tmp,"checkout"), alias=join(tmp,"repo");
  mkdirSync(join(repo,".git"),{recursive:true});
  writeFileSync(join(repo,".git","HEAD"),"ref: refs/heads/main\n");
  symlinkSync(repo,alias,"dir");
  const path=join(alias,"test-output-forbidden");
  const refused=run("--demo","--out",path);
  assert.notEqual(refused.status,0);
  assert.match(refused.stderr,/Keep outputs outside Git/);
  assert.equal(existsSync(path),false);
});

test("reject a register-only file, unmatched support, and silent text loss",()=>{
  for (const lang of ["es","ca"]) assert.throws(()=>plan(lang,"Hola 123 日"));
  const s = artificial("ca");
  const registerControl = structuredClone(s.laws);
  const fit=()=>profile({...s,registerControl});
  registerControl.phones.a.n++;
  assert.throws(fit,/counts/);
  registerControl.phones={};
  assert.throws(fit,/inventory/);
  assert.throws(()=>fitSpeaker([{...s,registerControl:{...s.laws,baseHz:680}},artificial("ja")]),/relative/);
});
