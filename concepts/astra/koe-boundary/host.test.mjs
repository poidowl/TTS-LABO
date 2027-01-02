import {test} from 'node:test';
import assert from 'node:assert/strict';
import {synthKuda} from '../../../src/engines/kuda.mjs';
import {encodeWavToKoe,renderKoeToWav} from '../../koe/src/koe_codec.mjs';
import {writeHost,readHost} from './host.mjs';
import {exactRows} from './source.mjs';

test('A score made with the planned clock replays through the ordinary decoder alone',()=>{
  for(const text of ['まだかな、もういいよ。','おかえりなさい。']){
    const x=writeHost(text), {frames,totalSamples}=exactRows(x);
    assert.ok(frames.some(r=>r.f0>0));
    assert.ok(frames.some(r=>r.f0===0));
    const raw=renderKoeToWav(x).pcm;
    assert.equal(raw.length,totalSamples);
    assert.ok(raw.some(x=>Math.abs(x)>.01)&&raw.every(Number.isFinite));
    assert.deepEqual(raw,readHost(x));
    assert.deepEqual(x,writeHost(text));
  }
});

test('Source interventions do not change clock, air, attack, shimmer or silent rows',()=>{
  const a=writeHost('あした、すきなけしきをみにいこう。');
  for(const source of [0,2]){
    const b=writeHost('あした、すきなけしきをみにいこう。',{source});
    assert.deepEqual(b.slice(0,16),a.slice(0,16));
    for(let i=16;i<a.length;i+=52) {
      assert.deepEqual(b.slice(i,i+4),a.slice(i,i+4));
      assert.deepEqual(b.slice(i+40,i+52),a.slice(i+40,i+52));
      if(!a[i]&&!a[i+1]) assert.deepEqual(b.slice(i,i+52),a.slice(i,i+52));
    }
    assert.notDeepEqual(readHost(a),readHost(b));
  }
});

test('Unassisted analysis still works, including rejection of a weak pitch guide',()=>{
  const text='こんにちは。';
  const {samples,sr}=synthKuda(text,{preset:'kawaii',rate:1,roomScale:0,srOut:24000});
  assert.deepEqual(writeHost(text,{guide:false,cycleWindow:'pair'}),encodeWavToKoe(samples,sr));
  assert.throws(()=>writeHost(''),/kana/);
  assert.throws(()=>writeHost(text,{hz:-10}),/pitch/);
  for(const pitchGuide of [[],[NaN],[.5],[1000]]){
    assert.throws(()=>encodeWavToKoe(new Float32Array(240),24000,{pitchGuide}),/guide/);
  }
  assert.throws(()=>encodeWavToKoe(new Float32Array(240),24000,{cycleWindow:'oops'}),/window/);
  const silent=encodeWavToKoe(new Float32Array(470),24000,{pitchGuide:[300,300],cycleWindow:'hann4'});
  assert.ok(exactRows(silent).frames.every(r=>!r.f0));
  assert.ok(readHost(silent).every(x=>x===0));
});
