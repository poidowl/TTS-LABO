import test from "node:test";
import assert from "node:assert/strict";
import {score, ending} from "./turn.mjs";

test("turn shape varies independently of the endpoint",()=>{
  const p = {n:100, moras:[{b:.2},{b:.38}],voiced:Array(100).fill(true)};
  p.voiced[60]=false;
  const a=ending(p,{INVITE:.896}), b=ending(p,{SETTLE:1,INVITE:1});
  assert.equal(a[98],b[98]);
  assert(Math.min(...b)<-2 && Math.min(...a)===0);
  assert(b.slice(0,40).every(x=>x===0));
  assert.equal(b[60],0);
  assert(ending(p,{}).every(x=>x===0));
  p.voiced.fill(false);
  assert(ending(p,{SETTLE:1}).every(x=>x===0));
});
test("one kana line with optional distinct goals",()=>{
  const parse=x=>score("AKINA VOICED 1\n"+x+"\nSAY いくよ");
  assert.deepEqual(parse("INTENT INVITE 0.896").goals,{INVITE:.896});
  for(const s of ["INTENT INVITE 2","INTENT SETTLE\nINTENT SETTLE","INTENT OTHER","SAY あ"])
    assert.throws(()=>parse(s));
});
