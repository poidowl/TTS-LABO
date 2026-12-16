import {test} from 'node:test';
import assert from 'node:assert/strict';
import {encodeWavToKoe} from '../../koe/src/koe_codec.mjs';
import {alignArticulation} from './align.mjs';
import {exactRows} from './source.mjs';
import {voice} from './fixture.mjs';

const pause=new Float32Array(2400);
function pair(v,w,pitch) {
  return encodeWavToKoe(Float32Array.from([...pause,...voice({v,hz:pitch,sec:.2}),
    ...pause,...voice({v:w,hz:pitch,sec:.2}),...pause]),24000);
}
const a=pair('a','i',245), b=pair('o','e',196);
const clock=[[0,0],[.1,.1],[.2,.2],[.7,.7]];

test('A self-transfer preserves all 52 bytes, including the breath track',()=>{
  assert.deepEqual(alignArticulation(a,a,clock),a);
  assert.deepEqual(alignArticulation(a,b,clock,{shape:false,air:false}),a);
  for(const m of [[],[[0,0],[.1,-.2]],[[0,0],[.8,.9]],[[.1,0],[.1,.5]]])
    assert.throws(()=>alignArticulation(a,b,m),/increasing/);
});

test('Only the selected articulation layers move, even with unequal landmarks',()=>{
  const original=a.slice(), m=[[.1,.1],[.3,.34],[.6,.6]];
  const x=alignArticulation(a,b,m,{air:false}),y=alignArticulation(a,b,m,{shape:false});
  const z=alignArticulation(a,b,m);
  const rows=exactRows(a).frames;
  assert.deepEqual(a,original);
  assert.notDeepEqual(z,a);
  assert.notDeepEqual(x,a);
  assert.notDeepEqual(y,a);
  assert.deepEqual(z.slice(0,16),a.slice(0,16));
  rows.forEach((r,i)=>{
    const off=i*52+16;
    for(let j=0;j<52;j++){
      const moving=i>=10&&i<60;
      const target=moving&&j>=40?y:moving&&j>=4&&j<32&&r.f0?x:a;
      assert.equal(z[off+j],target[off+j]);
      if(j<40) assert.equal(y[off+j],a[off+j]);
      if(j>=40) assert.equal(x[off+j],a[off+j]);
    }
  });
});
