// Constructive collision including the header, both edges and the last short row.
// Chosen by parameter search. This is an existence proof, not a frequency estimate.
import assert from 'node:assert/strict';
import {encodeWavToKoe as original} from './concepts/koe/src/original.mjs';
import {encodeWavToKoe as encode, parseKoeBytes as parse, renderKoeToWav as decode} from './concepts/koe/src/koe_codec.mjs';
import {renderKoe1Crystal48k as render} from './neon/solo02_kawaii/crystal_koe1_renderer.mjs';

const sr=25600, period=64, n=10241;
function tone(sign,h=9) {
  return Float32Array.from({length:n},(_,i)=>{
    const w=2*Math.PI*(i%period)/period;
    let v=.25*Math.sin(w)+.08*Math.sin(2*w);
    for(let m=3;m<=27;m++) {
      const amplitude=m===h?.004:m===7?.055:.01;
      v+=amplitude*Math.sin(w*m)*(m===h?sign:Math.sin(.07*m*m+39*.31*m));
    }
    return v;
  });
}
function component(x,h) {
  let sum=0;
  for(let i=0;i<period;i++) sum+=x[i]*Math.sin(2*Math.PI*i*h/period);
  return sum*2/period;
}
const a=tone(+1), b=tone(-1);
assert(Math.abs(component(a,9)-.004)<1e-7);
assert(Math.abs(component(b,9)+.004)<1e-7);
assert(Math.abs(component(a,1)-component(b,1))<1e-7);
for (const hop of [256,128]) {
  const E=x=>hop===256?original(x,sr):encode(x,sr,{hop});
  const p=E(a), q=E(b);
  assert.deepEqual(p,q);
  const meta=parse(p);
  assert.equal(meta.totalSamples,n);
  assert.equal(meta.frames.filter(r=>Math.abs(r.f0-400)<1).length,Math.floor(n/hop));
  assert.deepEqual(decode(p).pcm,decode(q).pcm);
  assert.deepEqual(render(p,{readLowPhase:true}).samples,render(q,{readLowPhase:true}).samples);
  // Same small phase reversal, moved inside the recorded harmonic orders.
  const r=E(tone(+1,7)),s=E(tone(-1,7));
  assert(!Buffer.from(r).equals(Buffer.from(s)));
  let affected=0;
  for(let i=16;i<r.length;i++) {
    const field=(i-16)%52;
    if(field>=32 && field<40 && r[i]!==s[i]) affected++;
  }
  assert(affected>0);
  console.log('H9 collision',1000*hop/sr,'ms',p.length,'equal bytes. H7 control',affected,'phase bytes differ');
}

// The same budget with a different meaning of the eight bytes.
import {encodeRelativeTrial} from './relative.mjs';
import {renderRelativeTrial} from './neon/solo02_kawaii/crystal_koe1_renderer.mjs';
for(const hop of [256,128]){
  const x=encodeRelativeTrial(a,sr,{hop}), y=encodeRelativeTrial(b,sr,{hop});
  assert.equal(x.length,encode(a,sr,{hop}).length);
  assert.throws(()=>parse(x),/magic/);
  assert.throws(()=>renderRelativeTrial(encode(a,sr,{hop})),/RP09/);
  let count=0;
  for(let i=0;i<x.length;i++) if(x[i]!==y[i]){
    assert(i>=16 && (i-16)%52===39);
    const d=(x[i]-y[i]+256)%256;
    assert(Math.abs(d-128)<=3);
    count++;
  }
  assert.equal(count,Math.floor(n/hop));
  const m=renderRelativeTrial(x).samples, p=renderRelativeTrial(y).samples;
  assert(m.every(Number.isFinite) && p.every(Number.isFinite));
  assert(!Buffer.from(m.buffer).equals(Buffer.from(p.buffer)));
  console.log('RP09',1000*hop/sr,'ms',count,'distinguished rows');
}

// Validate the angle in the rendered PCM independently of the decoded fields.
// The excitation is disabled for this metrology probe. The normal mix is checked above.
function angle(y,h) {
  const mid=9600, span=960;
  let re=0, im=0;
  for(let j=-span;j<=span;j++) {
    const a=h*2*Math.PI*j/120;
    const w=.5+.5*Math.cos(Math.PI*j/span);
    re+=w*y[mid+j]*Math.cos(a);
    im-=w*y[mid+j]*Math.sin(a);
  }
  return Math.atan2(im,re);
}
const rel=y=>angle(y,9)-9*angle(y,1);
const take=s=>renderRelativeTrial(encodeRelativeTrial(s,sr),{
  voicedAirScale:0,unvoicedAirScale:0, phaseDriftHz:0, iqrScale:1
}).samples;
const delta=Math.acos(Math.cos(rel(take(a))-rel(take(b))))*180/Math.PI;
console.log('PCM relative phase separation (degrees)',delta);
assert(delta>160);
