import test from "node:test"
import assert from "node:assert/strict"
import {track,experiment,sweep,audioCheck,render} from "./lag.mjs"
import {buildDm02FromGestures,buildDm02Bytes} from "../../neon/dm01/dm02_body_codec.mjs"

test("all 80 conditions agree with the swap formula and show opposite immediate trends",()=>{
  const rows=sweep()
  assert.equal(rows.length,80)
  rows.forEach(({miss,swap,afterI,predictedAfterI,scale},i)=>{
    assert.ok(Math.abs(afterI-predictedAfterI)<1e-12)
    if(scale>1) assert.ok(miss>rows[i-1].miss && swap<rows[i-1].swap)
  })
  const x=experiment("a","u",60,1), y=experiment("a","u",60,2)
  assert.ok(y.afterI>x.afterI && y.afterI>experiment("a","u",60,8).afterI)
})
test("doubling both duration and time constants preserves every endpoint",()=>{
  const a=track("eauieoua",60,1), b=track("eauieoua",120,2)
  a.ends.forEach((x,j)=>x.forEach((v,i)=>assert.ok(Math.abs(v-b.ends[j][i])<1e-8)))
})
test("instant control matches standard DM02 bytes; identical PCM has zero spectral distance",()=>{
  const seq="eaui"
  const normal=buildDm02FromGestures([...seq].map(sym=>({sym,ms:60})),{leadMs:0,tailMs:0})
  assert.deepEqual(buildDm02Bytes(track(seq,60,.001).rows),normal)
  assert.ok(audioCheck(seq,60,.001).every(x=>x.bandTV===0))
  assert.ok(audioCheck(seq,60,4).some(x=>x.bandTV>0))
  assert.deepEqual(render(seq,60,1),render(seq,60,1))
})
test("only formant commands vary; invalid comparisons fail",()=>{
  const other=rows=>rows.map(({f1,f2,f3,...rest})=>rest)
  assert.deepEqual(other(track("eaui",60,1).rows),other(track("eaui",60,4).rows))
  assert.throws(()=>track("aX",60,1))
  assert.throws(()=>track("au",61,1))
  assert.throws(()=>track("au",60,0))
  assert.throws(()=>experiment("a","a",60,1))
})
