import {test} from 'node:test';
import assert from 'node:assert/strict';
import {encodeWavToKoe,renderKoeToWav,parseKoeBytes,fftRadix2} from '../src/koe_codec.mjs';

function flat(sr, hop, frames=120) {
  const b=new Uint8Array(16+52*frames), d=new DataView(b.buffer);
  b.set([75,79,69,49,1,0]);
  d.setUint32(6,sr,true); d.setUint32(10,hop*frames,true); d.setUint16(14,hop,true);
  for(let i=16;i<b.length;i+=52) {
    b[i+2]=128;
    b.fill(82,i+40,i+52); // -54 dB per 512-point analysis bin
  }
  return b;
}
function power(x,skip) {
  let sum=0;
  for(let i=skip;i<x.length-skip;i++)sum+=x[i]*x[i];
  return sum/(x.length-2*skip);
}
const db=r=>10*Math.log10(r);
const render=(b,match=true)=>renderKoeToWav(b,{matchAirBins:match}).pcm;

test('Constant per-bin power survives hop and FFT size changes',()=>{
  for(const [sr,hop] of [[16000,160],[24000,120],[24000,240],[24000,257],
      [24000,480],[44100,441],[48000,240],[48000,480],[96000,960],[192000,1920]]) {
    const b=flat(sr,hop), x=renderKoeToWav(b).pcm, y=render(b);
    assert.deepEqual(x,render(b,false));
    let n=512, count=0;
    while(n<2*hop)n*=2;
    for(let i=1;i<n/2;i++) if(i*sr/n>=55&&i*sr/n<=11500) count++;
    const p0=count * (512/n) * 10**(-5.4);
    assert.ok(Math.abs(db(power(y,3*hop)/p0)) < .20, sr+' '+hop);
    assert.ok(Math.abs(db(power(x,3*hop)/power(y,3*hop))-db(n/512))<.00001);
    if(n===512) assert.deepEqual(x,y);
  }
});

test('The optional bin width only affects the aperiodic component',()=>{
  const sr=48000, hop=480, b=flat(sr,hop,25);
  for(let i=16;i<b.length;i+=52) {
    b[i+1]=32; b[i+11]=140; b[i+15]=119; b.fill(0,i+40,i+52);
  }
  assert.deepEqual(render(b),render(b,false));
});

test('Roundtrip of deterministic 0.6 to 9 kHz input at 24 and 48 kHz',()=>{
  // Comparisons to broadband white extending beyond the analysis bandwidth
  // would hide the extra factor of two at 48 kHz.
  for(const sr of [24000,48000]) {
    const n=65536, re=new Float64Array(n), im=new Float64Array(n);
    let seed=12345;
    for(let k=Math.ceil(600*n/sr);k<=Math.floor(9000*n/sr);k++) {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const a=seed*(2*Math.PI/2**32);
      re[k]=re[n-k]=19*Math.cos(a); im[k]=19*Math.sin(a); im[n-k]=-im[k];
    }
    fftRadix2(re,im,true);
    const x=Float32Array.from(re), b=encodeWavToKoe(x,sr), f=parseKoeBytes(b);
    const on=f.frames.filter(t=>t.f0>0).length;
    assert.equal(on,0);
    const p=power(x,3*f.hop), r=db(power(render(b),3*f.hop)/p);
    assert.ok(Math.abs(r)<1.15, sr+' '+r);
    if(sr===48000)assert.ok(db(power(render(b,false),3*f.hop)/p)>1.5);
  }
});
