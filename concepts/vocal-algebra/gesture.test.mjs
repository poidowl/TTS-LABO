import {test} from "node:test"
import assert from "node:assert/strict"
import {identity,approach,then,apply,word,swapGap} from "./gesture.mjs"
import {probe,compare,prediction} from "./probe.mjs"

const A=approach([950,1710,3200],[.5,.25,.125])
const U=approach([500,1680,3560],[.25,.5,.25])
const I=approach([495,2980,3680],[.5,.5,.5])
test("identity, order and associativity on dyadic examples",()=>{
  assert.deepEqual(word([]),identity)
  assert.deepEqual(then(identity,A),then(A,identity))
  assert.deepEqual(then(A,identity),A)
  assert.deepEqual(then(then(A,U),I),then(A,then(U,I)))
  assert.notDeepEqual(then(A,U),then(U,A))
  assert.throws(()=>approach([0,1,2],[1,-1,0]))
})
test("common prefix cancels; reset erases the entire difference",()=>{
  for(const x of [[0,0,0],[445,2240,3500]]) {
    const ab=apply(word([A,U,I]),x)
    const ba=apply(word([U,A,I]),x)
    assert.deepEqual(ab.map((v,i)=>v-ba[i]),swapGap(A,U,I))
  }
  const reset=approach([495,2980,3680],[0,0,0])
  assert.deepEqual(word([A,U,reset]),word([U,A,reset]))
})
test("all 25 ordered vowel pairs agree with closed form",()=>{
  for(const a of "aiueo") for(const b of "aiueo") for(let ms=0;ms<=240;ms+=10)
    assert.ok(prediction(a,b,ms).checkHz<1e-9)
})
test("polarity changes PCM without changing band powers",()=>{
  const x=Float32Array.from({length:480},(_,i)=>Math.cos(i*.17))
  const r=compare(x,x.map(v=>-v))
  assert.ok(r.pcmRms>1)
  assert.equal(r.bandTV,0)
  assert.equal(compare(x,new Float32Array(480)).bandTV,null)
})
test("identical sequence control and matched DM02 swap",()=>{
  const control=probe("a","a")
  assert.deepEqual(control.left,control.right)
  const {report}=probe()
  assert.equal(report.frames.length,54)
  assert.ok(report.frames.some(f=>f.segment==="suffix" && f.pcmRms>0))
  assert.ok(report.frames.every(f=>f.bandTV!==null && f.bandTV>=0 && f.bandTV<=1+1e-10))
  assert.throws(()=>probe("unknown","a"))
})
