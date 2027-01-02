import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderBinAir} from './bin-air.mjs';
function flat(sr,hop,totalSamples=sr) {
  const n=Math.ceil(totalSamples/hop);
  const frames=Array.from({length:n},()=>({airBinDb:new Float64Array(12).fill(-60)}));
  return {sr,hop,totalSamples,frames,byteLength:16+52*n};
}
test('Air respects source FFT bin width, source Nyquist and the absolute output clock',()=>{
  for(const [sr,hop] of [[16000,80],[24000,120],[24000,240],[44100,221],[48000,480],[96000,960]]) {
    const x=flat(sr,hop,sr-17),y=renderBinAir(x);
    assert.equal(y.length,Math.round(48000*x.totalSamples/sr));
    const z=y.subarray(2400,-2400),p=z.reduce((v,a)=>v+a*a,0)/z.length;
    let n=512;while(n<2*hop*48000/sr||n<512*48000/sr)n*=2;
    const step=48000/n;
    let sum=0;
    for(let i=1;i<n/2;i++) if(i*step>=55&&i*step<=11500&&i*step<sr/2)sum+=1e-6*step*512/sr;
    assert.ok(Math.abs(p/sum-1)<.06,[sr,hop,p/sum].join(' '));
  }
});
test('Local air edits leave every non-overlapping output sample identical',()=>{
  const f=flat(24000,120), y=renderBinAir(f);
  assert.deepEqual(renderBinAir(f),y);
  f.frames[5].airBinDb.fill(-95);
  const z=renderBinAir(f);
  assert.notDeepEqual(y,z);
  assert.deepEqual(y.subarray(0,1080),z.subarray(0,1080));
  assert.deepEqual(y.subarray(1560),z.subarray(1560));
  for(const fr of f.frames)fr.airBinDb.fill(-95);
  assert.ok(renderBinAir(f).every(v=>v===0));
});
test('Reject truncated clocks and incompatible geometry',()=>{
  const x=flat(24000,120);
  for(const more of [{byteLength:17},{totalSamples:0},{hop:0},{hop:2000},{sr:192000}])
    assert.throws(()=>renderBinAir({...x,...more}),RangeError);
});
