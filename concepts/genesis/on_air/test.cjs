const test = require('node:test')
const assert = require('node:assert/strict')
const render = require('./render.cjs')
const decode = require('./sparkless.cjs')

test('station ABI and embedded baseline', () => {
  const code = Buffer.alloc(16 + 50*132)
  code.write('FS01')
  code.writeUInt32LE(48000,4)
  code.writeUInt32LE(24000,8)
  code.writeUInt32LE(50,12)
  for(let i=0;i<50;i++){
    if(i>=20 && i<26) continue
    code.writeUInt16LE(1080,16+i*132)
    code[18+i*132]=168
  }
  const pcm=render(code)
  assert.equal(pcm.length,24000)
  assert.ok(pcm.some(v=>v!==0))
  assert.deepEqual(pcm,decode(code,{restartAfterRest:true}))
  assert.throws(()=>render(code.subarray(0,-1)))
  assert.throws(()=>render(code,{}))
  code.writeUInt32LE(24000,4)
  assert.throws(()=>render(code))
})
