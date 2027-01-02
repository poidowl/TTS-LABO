import {test} from 'node:test';
import assert from 'node:assert/strict';
import {encodeWavToKoe,renderKoeToWav} from '../../koe/src/koe_codec.mjs';
import {exactRows,minAt,relations,remap,moveSource} from './source.mjs';
import {voice,letters,sr} from './fixture.mjs';
const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x));
const example=encodeWavToKoe(Float32Array.from([...new Float32Array(1440),...voice({v:'i',hz:256}),...new Float32Array(1853)]),sr);

test('Exact excitation/filter ambiguity even before encoding',()=>{
  // At least two source/tract pairs give the identical observation.
  // Dyadic amplitudes make this an exact identity in the sample type.
  const x=Float32Array.from({length:9600},(_,i)=>i%96===0?.125:i%96===1?-.125:0);
  const fir=(z,g)=>z.map((a,i)=>a+g*(z[i-1]||0));
  const u=fir(x,.5);
  assert.notDeepEqual(u,x);
  const a=fir(u,-.25), b=x.map((z,i)=>z+.25*(x[i-1]||0)-.125*(x[i-2]||0));
  assert.deepEqual(a,b);
  assert.deepEqual(encodeWavToKoe(a,sr),encodeWavToKoe(b,sr));
});

test('Linear shift cancels. Changing an individual harmonic usually survives.',()=>{
  const p=[1,2,4,-.5,.9,1.2,1.7,2.2];
  const a=relations(p);
  assert.equal(a.length,32);
  for(const d of [-1.59,.183,Math.PI]){
    const b=relations(p.map((x,i)=>x+(i+1)*d));
    assert.ok(a.every((x,i)=>Math.abs(x-b[i])<1e-12));
  }
  const c=p.slice(); c[0]+=.5;
  assert.notDeepEqual(a,relations(c));
  assert.deepEqual(relations(p,2),relations(c,2));
});

test('Strict row accounting, no subjective gate',()=>{
  for(const bytes of [example.slice(0,15),example.slice(0,16),example.slice(0,-1),
    example.slice(0,-52),Uint8Array.from([...example,0]),Uint8Array.from([...example,...example.slice(-52)])])
    assert.throws(()=>exactRows(bytes));
  for(const j of [0,4,6,10,14]) {
    const b=example.slice();
    b.fill(0,j,j+([0,6,10].includes(j)?4:2));
    assert.throws(()=>moveSource(b));
  }
  for (const settings of [{from:3},{mix:NaN},{mix:-1},{to:-2}])assert.throws(()=>moveSource(example,settings));
  assert.throws(()=>remap(example,()=>({deltaDb:new Array(28).fill(NaN),deltaPhase:new Array(8).fill(0)})));
  const f=exactRows(example).frames;
  assert.ok(f.some(x=>x.f0>0)&&f.some(x=>!x.f0));
  const hdr=example.slice(0,16);
  // A deliberately flat, high, broadband control remains structurally legal.
  assert.doesNotThrow(()=>exactRows(Uint8Array.from([...hdr,...example.slice(16).fill(255)])));
});

test('A level-only intervention can preserve total phase to half a byte step',()=>{
  const input=Buffer.from(example), orig=input.slice().toString('hex');
  const b=moveSource(input,{phase:false});
  const a=exactRows(input), z=exactRows(b);
  let count=0,raw=0,peak=0;
  for(let i=0;i<a.frames.length;i++){
    const r=a.frames[i],s=z.frames[i],j=16+i*52;
    for(let k=0;k<52;k++)if(!r.f0||k<4||k>=40)assert.equal(b[j+k],input[j+k]);
    if(!r.f0)continue;
    const pm=minAt(r.voicedDb,r.f0,sr), pn=minAt(s.voicedDb,s.f0,sr);
    for(let h=0;h<8;h++){
      const err=wrap(pn[h]+s.lowPhase[h]-pm[h]-r.lowPhase[h]);
      peak=Math.max(peak,Math.abs(err));
      raw=Math.max(raw,Math.abs(wrap(pn[h]-pm[h]))); count++;
    }
  }
  assert.ok(count>0&&raw>.05&&peak<=Math.PI/256+1e-12);
  assert.equal(input.toString('hex'),orig);
  assert.deepEqual(b.slice(0,16),example.slice(0,16));
});

test('Identity is bit exact. A real edit reaches the standard player.',()=>{
  assert.deepEqual(moveSource(example,{mix:0}),example);
  assert.deepEqual(moveSource(example,{to:1}),example);
  assert.deepEqual(moveSource(example,{phase:false,level:false}),example);
  const a=renderKoeToWav(example).pcm;
  for(const v of letters) {
    const b=encodeWavToKoe(voice({v}),sr);
    const p=renderKoeToWav(moveSource(b,{level:false})).pcm;
    assert.ok(p.every(Number.isFinite));
    assert.notDeepEqual(p,renderKoeToWav(b).pcm);
  }
  assert.equal(a.length,renderKoeToWav(moveSource(example)).pcm.length);
});
