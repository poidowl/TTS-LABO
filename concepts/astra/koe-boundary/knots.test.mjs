import {test} from 'node:test';
import assert from 'node:assert/strict';
import {expandExperiment as expand, packExperiment as pack} from './knots.mjs';
import {encodeWavToKoe,parseKoeBytes} from '../../koe/src/koe_codec.mjs';
import {voice} from './fixture.mjs';
const x=new Float32Array(136*240-7);
x.set(voice({v:'e',sec:.4,hz:238}),179);
x.set(voice({v:'a',sec:.3,hz:320}),16890);
const score=encodeWavToKoe(x,24000);
const strategies=['uniform','length','split','edges'];
test('Time and padding count. Only the packet participates in expansion.',()=>{
  for(const k of [20,60,136])for(const strategy of strategies) {
    const budget=20+k*52;
    const b=Uint8Array.from(score);
    const p=pack(b,budget,{strategy});
    b.fill(255);
    assert.equal(p.length,budget);
    assert.throws(()=>parseKoeBytes(p));
    const {bytes,indices,used}=expand(p);
    const q=indices.length;
    assert.equal(q,Math.floor(k*52/(strategy==='uniform'?52:54)));
    assert.equal(used,20+q*(strategy==='uniform'?52:54));
    assert.equal(indices[0],0);assert.equal(indices.at(-1),135);
    assert.deepEqual(bytes.slice(0,16),score.slice(0,16));
    for(const i of indices)assert.deepEqual(bytes.slice(16+52*i,68+52*i),score.slice(16+52*i,68+52*i));
    if(strategy==='edges'&&k>=60) {
      const on=b=>parseKoeBytes(b).frames.map(x=>x.f0>0);
      assert.deepEqual(on(bytes),on(score));
    }
  }
});
test('Endpoints, plateaus, circular phase and no-op roundtrip',()=>{
  for(const n of [1,2,3,26,180]){
    const b=encodeWavToKoe(new Float32Array(n*240),24000);
    for(const strategy of strategies) {
      for(const k of [Math.min(2,n),Math.ceil(.5*n)+Number(n===2),n]) {
        assert.deepEqual(expand(pack(b,20+54*k,{strategy})).bytes,b);
      }
    }
  }
  const s=encodeWavToKoe(new Float32Array(720),24000);
  s[16+1]=s[16+104+1]=38;s[16+32]=255;s[16+104+32]=1;
  assert.equal(expand(pack(s,124,{strategy:'uniform'})).bytes[16+52+32],0);
});
test('Broken clocks and undersized budgets are refused',()=>{
  const b=pack(score,20+20*52);
  const m=Uint8Array.from(b);m[74]=0;m[75]=0;
  assert.throws(()=>expand(m),/clock/);
  assert.throws(()=>pack(score,20+104));
  assert.throws(()=>expand(b.slice(0,40)));
  assert.throws(()=>pack(score,2400,{strategy:'missing'}));
  b[b.length-1]=1;assert.throws(()=>expand(b),/padding/);
});
