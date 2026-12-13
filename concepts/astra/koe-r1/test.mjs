import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {render,expand,wav,importKoe} from './koe-r.mjs'
const s=JSON.parse(readFileSync(new URL('vowel.json',import.meta.url)))
const y=render(s), copy=structuredClone
assert.equal(y.length,24000)
assert.deepEqual(y,render(expand(s)))
assert.deepEqual(wav(y),wav(render(s)))
function edit(field,x){
  const v=expand(copy(s))
  for(const f of v.frames)f[field]=x
  return render(v)
}
function power(x,hz){
  let a=0,b=0
  for(let i=4800;i<9600;i++){
    a+=x[i]*Math.cos(2*Math.PI*hz*i/24000)
    b+=x[i]*Math.sin(2*Math.PI*hz*i/24000)
  }
  return Math.hypot(a,b)
}
function rms(x){return Math.sqrt(x.reduce((s,v)=>s+v*v,0)/x.length)}
assert.ok(power(edit('spectrumDb',[[0,-50],[10800,-80]]),400)<power(y,400))
assert.ok(power(edit('peaks',[[1200,120,19]]),800)<power(y,800))
assert.ok(power(edit('peaks',[[800,600,19]]),600)>power(y,600))
const phase=edit('phaseRad',[0,1.4])
assert.notDeepEqual(phase,y)
assert.ok(Math.abs(power(phase,400)-power(y,400))<1e-7)
assert.ok(rms(edit('attackMs',150).slice(0,960))<rms(y.slice(0,960)))
assert.ok(rms(edit('releaseMs',200).slice(-960))<rms(y.slice(-960)))
const v=expand(s)
v.frames.forEach((f,i)=>{if(i>=50)f.peaks[0][0]+=300})
const moved=render(v)
assert.deepEqual(moved.slice(0,11880),y.slice(0,11880))
assert.notDeepEqual(moved.slice(12120),y.slice(12120))
assert.throws(()=>edit('peaks',[[800,0,20]]))
assert.throws(()=>render({...s,frames:[{delta:{}}]}))
assert.throws(()=>wav([2]))
assert.throws(()=>importKoe(Buffer.alloc(100)))
if(process.argv[2]){
  const mc=importKoe(readFileSync(process.argv[2]))
  const a=render(mc)
  for(const f of mc.frames){f.peaks=[];delete f.base}
  assert.deepEqual(a,render(mc))
}
console.log('KOE-R1 tests passed')

