import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {controls} from "./wisp.mjs";
import {score} from "./turn.mjs";
import {r8} from "./r8.mjs";

const parse = line => score("AKINA VOICED 2\n"+line+"\nSAY もういっかいいくよ");
test("use inclusive mora spans and retain pitch intents",()=>{
  const p = parse("INTENT INVITE\nWISP SWAY 0 AT 2-3\nWISP SWAY 2 AT 4");
  assert.equal(p.goals.INVITE,1);
  assert.deepEqual(controls(Array(5).fill(0),p.rules).map(x=>x.SWAY),[1,0,0,2,1]);
  for (const bad of ["SWAY 3","RISE -1","OTHER 1","RISE 1 AT 0","COUPLE 1 AT 3-2",
    "SWAY 1 AT 2-3\nWISP SWAY 0 AT 3"]) assert.throws(()=>parse("WISP "+bad));
  assert.throws(()=>controls([1],parse("WISP RISE 1 AT 2").rules));
  assert.throws(()=>score("AKINA VOICED 1\nWISP RISE 1\nSAY あ"));
  assert.throws(()=>r8("unknown",p));
});

const host = process.env.AKINA_R8_HOST;
test("R8b matches the unedited binary stream and each axis reaches PCM",{skip:!host},()=>{
  const raw = readFileSync(host,"utf8");
  const run = line => r8(raw,parse(line));
  const base = run("");
  const axes = ["RISE","SWAY","PRESENCE","COUPLE"];
  const env = {...process.env, HOME:"/nonexistent", AKINA_ATLAS:""};
  assert(base.out.equals(execFileSync(process.execPath,[host,parse("").kana],{env})));
  assert(base.out.equals(run(axes.map(k=>"WISP "+k+" 1").join("\n")).out));
  for (const k of axes) {
    const b = run("WISP "+k+" 0");
    assert.equal(b.koe.length,base.koe.length);
    assert(!Buffer.from(b.koe).equals(base.koe));
    assert(!b.audio.equals(base.audio));
  }
  const local = run("WISP PRESENCE 0 AT 6-8");
  assert(Buffer.from(local.koe.slice(0,16+60*132)).equals(base.koe.slice(0,16+60*132)));
  assert(!local.audio.equals(base.audio));
  assert(!run("INTENT INVITE\nWISP RISE 1").audio.equals(base.audio));
});
