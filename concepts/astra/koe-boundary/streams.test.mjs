import {test} from 'node:test';
import assert from 'node:assert/strict';
import {packStreams,expandStreams} from './streams.mjs';
import {writeHost,readHost} from './host.mjs';
import {encodeWavToKoe,parseKoeBytes} from '../../koe/src/koe_codec.mjs';
const score=writeHost('まだかな、きこえる。');
const voiced=x=>parseKoeBytes(x).frames.map(f=>f.f0>0);
test('Each stream has its own clock. The decoder receives exactly the budget.',()=>{
  const mask=voiced(score),n=mask.length;
  for(const bits of [2,4,6,7,8]) for(const target of [20,60]){
    const budget=20+52*Math.round(n*target/136);
    const src=Uint8Array.from(score),p=packStreams(src,budget,{bits});
    src.fill(0);
    assert.equal(p.length,budget);
    assert.throws(()=>parseKoeBytes(p));
    const {bytes,usedBits,indices:[v,a]}=expandStreams(p);
    assert.ok(usedBits<=budget*8&&usedBits>=160+2*n);
    assert.deepEqual(bytes.slice(0,16),score.slice(0,16));
    assert.deepEqual(voiced(bytes),mask);
    for(const i of v)assert.ok(mask[i]);
    for(const i of a)assert.ok(score.subarray(56+52*i,68+52*i).some(Boolean));
    assert.ok(readHost(bytes).every(Number.isFinite));
  }
});
test('Dormant traces are not transported. Active streams can be exact.',()=>{
  for(const n of [1,2,3,128]){
    const raw=encodeWavToKoe(new Float32Array(n*240),24000);
    raw.fill(0,16);
    for(let i=0;i<n;i++){
      const j=16+52*i;
      if(i%3!==0){
        raw[j]=1;raw[j+1]=32;
        for(let k=3;k<40;k++)raw[j+k]=(k*5+i*31)%256;
      }
      if(i%2!==0){
        raw[j+2]=192;
        for(let k=40;k<52;k++)raw[j+k]=(k*4+i*71)%256;
      }
    }
    const pack=packStreams(raw,20+54*n,{bits:8});
    assert.deepEqual(expandStreams(pack).bytes,raw);
  }
});
test('Invalid budgets, reserved fields, stream tags and padding are rejected',()=>{
  const n=voiced(score).length;
  assert.throws(()=>packStreams(score,21));
  assert.throws(()=>packStreams(score,20+52*n,{bits:3.5}));
  const p=packStreams(score,20+52*n);
  for(const i of [0,16,18,p.length-1]){
    const b=Uint8Array.from(p);b[i]=255;
    assert.throws(()=>expandStreams(b));
  }
});
