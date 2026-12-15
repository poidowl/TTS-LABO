import test from 'node:test';
import assert from 'node:assert/strict';
import {synthSolo02} from '../../../src/engines/solo02.mjs';
import {measureAirCaress1D} from '../../../src/air_caress.mjs';
import {parseKoeBytes} from '../../koe/src/koe_codec.mjs';
import {bake,play} from './bake.mjs';

test('baked Mirai preserves timing and replays from KOE1 alone', () => {
  const src = synthSolo02('まだかな、もういいよ。', {rate:1}).koe;
  const before = Uint8Array.from(src);
  const dst = bake(src);
  assert.deepEqual(Uint8Array.from(src),before);
  assert.equal(dst.length,src.length);
  assert.deepEqual(dst.slice(0,16),before.slice(0,16));
  assert.notDeepEqual(dst,before);
  for(let i=16;i<dst.length;i+=52) {
    assert.equal(Boolean(dst[i]||dst[i+1]),Boolean(src[i]||src[i+1]));
    assert.deepEqual(dst.slice(i+2,i+4),before.slice(i+2,i+4));
    assert.deepEqual(dst.slice(i+32,i+40),before.slice(i+32,i+40));
  }
  const {sr,samples}=play(dst);
  assert.equal(sr,48000);
  assert.equal(samples.length,480*(dst.length-16)/52);
  assert.ok(samples.every(Number.isFinite) && samples.some(x=>Math.abs(x)>0.1));
  assert.deepEqual(samples,play(Buffer.from(dst)).samples);
  assert.throws(()=>play(dst.slice(0,-1)));
  assert.throws(()=>bake(src.slice(0,16)));
});

test('baked akina_mc (MC / TTS B) preserves KOE1 invariants and replays from fixed play()', () => {
  const src = synthSolo02('まだ、かえらへんよ。', {rate:0.88}).koe;
  const before = Uint8Array.from(src);
  const dst = bake(src, 'akina_mc');
  const mirai = bake(src, 'mirai');
  assert.deepEqual(Uint8Array.from(src), before);
  assert.equal(dst.length, src.length);
  assert.deepEqual(dst.slice(0,16), before.slice(0,16));
  assert.notDeepEqual(dst, before);
  assert.notDeepEqual(dst, mirai);
  for(let i=16;i<dst.length;i+=52) {
    assert.equal(Boolean(dst[i]||dst[i+1]),Boolean(src[i]||src[i+1]));
    assert.deepEqual(dst.slice(i+2,i+4),before.slice(i+2,i+4));
    assert.deepEqual(dst.slice(i+32,i+40),before.slice(i+32,i+40));
  }
  const {sr,samples}=play(dst);
  assert.equal(sr,48000);
  assert.equal(samples.length,480*(dst.length-16)/52);
  assert.ok(samples.every(Number.isFinite) && samples.some(x=>Math.abs(x)>0.1));
  assert.throws(()=>bake(src, 'unknown_voice'));
});

test('baked akina_mc Pareto V4 achieves multi-clause expressive IQR and click-free AirCaress', () => {
  const src = synthSolo02('あんまりこう、じょせいとしたり、ははおやとしたりしては、もくひょうにはしたくないんです。', {rate:0.88}).koe;
  const dst = bake(src, 'akina_mc');
  const {frames} = parseKoeBytes(dst);
  const f0s = frames.filter(f => f.f0 > 60).map(f => f.f0).sort((a,b) => a - b);
  assert.ok(f0s.length > 20);
  const p25 = f0s[Math.floor(f0s.length * 0.25)];
  const p75 = f0s[Math.floor(f0s.length * 0.75)];
  const iqrSt = 12 * Math.log2(p75 / p25);
  assert.ok(iqrSt >= 3.5, `expected multi-clause IQR >= 3.5 st, got ${iqrSt.toFixed(2)}`);

  const {sr, samples} = play(dst);
  const ac = measureAirCaress1D(samples, sr);
  assert.equal(ac.electricClickFlag, false);
  assert.ok(ac.caressScorePct >= 70, `expected AirCaress >= 70%, got ${ac.caressScorePct.toFixed(1)}%`);
});
