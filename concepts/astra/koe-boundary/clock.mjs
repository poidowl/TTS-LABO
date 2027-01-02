import assert from 'node:assert/strict';
import {encodeWavToKoe as encode,renderKoeToWav as js,parseKoeBytes} from './concepts/koe/src/koe_codec.mjs';
import {renderKoeToWav as jsOld} from './concepts/koe/src/original.mjs';
import {renderKoe1Crystal48k as play} from './neon/solo02_kawaii/crystal_koe1_renderer.mjs';
import {renderKoe1Crystal48k as old} from './neon/solo02_kawaii/original.mjs';

function rows(sr,hop,length) {
  const x=Float32Array.from({length},(_,i)=>.3*Math.sin(i*2*Math.PI*325/sr));
  return encode(x,sr,{hop,force:new Float64Array(Math.ceil(length/hop)).fill(325)});
}
const same=(a,b)=>assert(Buffer.from(a.buffer).equals(Buffer.from(b.buffer)));
const opts={centerRows:true,followPitch:true,readLowPhase:true};
for (const [sr,hop,n] of [[24000,240,24000],[24000,120,4801],[44100,221,44100],
    [22050,221,22050],[25600,128,10241],[24000,240,240],[48000,480,38]]){
  const z=rows(sr,hop,n);
  const y=play(z,opts).samples;
  same(play(z).samples,old(z).samples);
  assert.equal(y.length,Math.round(n*48000/sr));
  assert(y.every(Number.isFinite));
  console.log(sr,hop,n,'samples at 48k',old(z).samples.length,'->',y.length);
}
const bad=rows(24000,240,4800);
new DataView(bad.buffer).setUint32(10,4801,true);
assert.throws(()=>play(bad,opts),/consistently timed/);

// A silent first row followed by a voiced second row. No air at any time.
const z=rows(24000,240,2400);
z.fill(0,16,16+52);
for(let k=16;k<z.length;k+=52) z.fill(0,k+40,k+52);
const a=js(z).pcm,b=js(z,{holdFirst:true}).pcm;
same(a,jsOld(z).pcm);
assert(a.subarray(0,120).some(x=>Math.abs(x)>1e-5));
assert(b.subarray(0,120).every(x=>x===0));
assert(b.subarray(121,360).some(x=>Math.abs(x)>1e-5));
console.log('first half-row peak',Math.max(...a.slice(0,120).map(Math.abs)),
  '->',Math.max(...b.slice(0,120).map(Math.abs)));

// A known pitch ramp. Check row timestamps in real PCM by coherent H1
// demodulation, independent of any render trace or score readback.
const p=rows(24000,240,7200);
const frames=parseKoeBytes(p).nFrames;
const v=new DataView(p.buffer);
for(let k=0;k<frames;k++){
  const offset=16+52*k;
  v.setUint16(offset,(205+15*k)*32,true);
  p.fill(0,offset+4,offset+52);
  p.fill(145,offset+4,offset+14);
}
function pitch(y,n,f){
  function phase(center) {
    let s=0,c=0;
    for(let j=-240;j<=240;j++){
      const a=(center+j)*2*Math.PI*f/48000;
      const w=(.5+.5*Math.cos(j*Math.PI/240))*y[center+j];
      s-=w*Math.sin(a);
      c+=w*Math.cos(a);
    }
    return Math.atan2(s,c);
  }
  const d=phase(n+48)-phase(n-48);
  return f+Math.atan2(Math.sin(d),Math.cos(d))*500/(2*Math.PI);
}
const ramp=centerRows=>{
  const y=play(p,{centerRows,followPitch:true,readLowPhase:true}).samples;
  const errors=[];
  for(let k=4;k<frames-3;k++){
    const f=205+15*k;
    errors.push(Math.abs(pitch(y,480*k+240,f)-f));
  }
  return errors.sort((a,b)=>a-b)[errors.length>>1];
};
const lead=ramp(false), center=ramp(true);
console.log('median ramp error Hz',lead,'->',center);
assert(lead>6 && center<1);
