import assert from 'node:assert/strict';
import {encodeWavToKoe as encode} from './concepts/koe/src/koe_codec.mjs';
import {renderKoe1Crystal48k as play} from './neon/solo02_kawaii/crystal_koe1_renderer.mjs';
import {renderKoe1Crystal48k as stock} from './neon/solo02_kawaii/original.mjs';
const sr=24000;
const x=Float32Array.from({length:sr},(_,i)=>{
  const a=2*Math.PI*i/60;
  return .3*Math.cos(a)+.13*Math.cos(2*a+(i>=sr/2?1.5:0))+.08*Math.cos(3*a+.2);
});
for(const hop of [240,120]){
  const opts={hop,force:new Float64Array(sr/hop).fill(400)};
  const a=encode(x,sr,opts), b=encode(x,sr,{...opts,direct:true});
  let n=0;
  for(let j=0;j<a.length;j++)if(a[j]!==b[j]){
    const k=(j-16)%52;
    assert(k>=32 && k<40);
    n++;
  }
  assert(n>0);
  const eq=(s,t)=>Buffer.from(s.samples.buffer).equals(Buffer.from(t.samples.buffer));
  assert(eq(stock(a),play(a)));
  assert(eq(play(a),play(b)));
  const p={readLowPhase:true};
  assert(!eq(play(a,p),play(b,p)));
  console.log(hop/24,'ms:',n,'changed phase bytes. Default identical, opt-in responds.');
}
