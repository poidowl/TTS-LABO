import assert from 'node:assert/strict'
import {resolveAngel,renderAngel} from './angel.mjs'
import {renderKoeToWav} from '../../koe-script/src/koe_codec.mjs'
import {encodeRiffWav16} from '../../koe-script/src/wav_io.mjs'
for(const line of ['あ','ねえ、きこえる？','@angel: あした、そらをみよう。']){
 const {koe,legacy}=resolveAngel(line)
 assert.deepEqual(resolveAngel(line).koe,koe)
 assert.deepEqual(renderAngel(legacy),encodeRiffWav16(renderKoeToWav(legacy).pcm,24000))
 assert.notDeepEqual(renderAngel(koe),renderAngel(legacy))
 assert.throws(()=>renderAngel(koe.slice(0,-1)))
 assert.deepEqual(renderAngel(koe),renderAngel(koe))
}
assert.throws(()=>resolveAngel(''))
assert.throws(()=>resolveAngel('あ',{pitch:NaN}))
const damaged=resolveAngel('てすと').koe
damaged[7]=255
assert.throws(()=>renderAngel(damaged))
const sample=resolveAngel('あ').koe
const edit=sample.slice()
edit[19]=1
assert.throws(()=>renderAngel(edit))
edit[19]=0
let pos=11
while(pos<edit.length&&!(edit[pos+7]&1))pos+=9
assert.ok(pos+8<edit.length)
edit[pos+8]=101
assert.throws(()=>renderAngel(edit))
edit[pos+8]=sample[pos+8]?0:100
assert.notDeepEqual(renderAngel(edit),renderAngel(sample))
for(const duration of [1,2,3,4,9,20]){
 const size=20+2*Math.min(duration,3)
 const bytes=new Uint8Array(size)
 bytes.set(sample.slice(0,11))
 bytes.set([2,0,0,0,96,duration,0,1,70],11)
 const dv=new DataView(bytes.buffer)
 for(let j=20;j<size;j+=2)dv.setUint16(j,32*280,true)
 assert.equal(renderAngel(bytes).length,44+480*duration)
 assert.throws(()=>renderAngel(bytes.slice(0,-1)))
 for(const hz of [164,491]){
  dv.setUint16(size-2,hz*32,true)
  assert.throws(()=>renderAngel(bytes))
 }
}
const line='あおい、うみへいこう。'
const base=resolveAngel(line).koe
assert.deepEqual([...base.slice(4,11)],[5,160,48,144,9,5,25])
for(const [i,key,max] of [[8,'jawLag',20],[9,'tongueLead',15],[10,'lipLead',30]]){
 const other=resolveAngel(line,{[key]:max}).koe
 assert.deepEqual(other.slice(11),base.slice(11))
 assert.notDeepEqual(renderAngel(base),renderAngel(other))
 other[i]++
 assert.throws(()=>renderAngel(other))
 for(const value of [-.5,.3,max+.5,NaN])assert.throws(()=>resolveAngel(line,{[key]:value}))
}
console.log('OK')
