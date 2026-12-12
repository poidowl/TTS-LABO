import assert from 'node:assert/strict'
import {resolveOpenA} from './open_a.mjs'
import {resolveAngel,renderAngel} from '../gesture/angel.mjs'
for(const text of ['あ','ああああ','あいうえお。','たからもの','い。','う。','え。','お。','きいてみよう。']){
 const orig=resolveAngel(text).legacy
 assert.deepEqual(resolveOpenA(text,0),orig)
 const changed=resolveOpenA(text,.5)
 assert.equal(changed.length,orig.length)
 if(['あ','ああああ','あいうえお。','たからもの'].includes(text))assert.notDeepEqual(changed,orig)
 else assert.deepEqual(changed,orig)
 for(let i=0;i<orig.length;i++){
  if(orig[i]!==changed[i]){
   const j=(i-16)%52
   assert(i>=16&&j>=4&&j<32)
   assert(orig[i-j]||orig[i-j+1])
  }
 }
 assert.equal(renderAngel(changed).length,renderAngel(orig).length)
}
assert.throws(()=>resolveOpenA('あ',NaN))
assert.throws(()=>resolveOpenA('あ',2))
console.log('Resolver checks passed')
