import test from 'node:test';
import assert from 'node:assert/strict';
import {synthSolo02} from '../../../src/engines/solo02.mjs';
import {measureAirCaress1D} from '../../../src/air_caress.mjs';
import {parseKoeBytes} from '../../koe/src/koe_codec.mjs';
import {bake,play,playImagination} from './bake.mjs';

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

test('baked akina_mc Swell-and-Calm V5 eliminates F0 ghosts and renders cleanly via play() and playImagination()', () => {
  const src = synthSolo02('あんまりこう、じょせいとしたり、ははおやとしたりしては、もくひょうにはしたくないんです。', {rate:0.88}).koe;
  const dst = bake(src, 'akina_mc');
  const {frames} = parseKoeBytes(dst);
  const f0s = [];
  const dSt = [];
  let prev = 0;
  for (const f of frames) {
    if (f.f0 > 60) {
      f0s.push(f.f0);
      if (prev > 60) dSt.push(Math.abs(12 * Math.log2(f.f0 / prev)));
      prev = f.f0;
    } else prev = 0;
  }
  f0s.sort((a,b) => a - b);
  dSt.sort((a,b) => a - b);
  assert.ok(f0s.length > 20);
  const iqrSt = 12 * Math.log2(f0s[Math.floor(f0s.length * 0.75)] / f0s[Math.floor(f0s.length * 0.25)]);
  const d90 = dSt[Math.floor(dSt.length * 0.90)];
  assert.ok(iqrSt >= 2.5, `expected expressive IQR >= 2.5 st, got ${iqrSt.toFixed(2)}`);
  assert.ok(d90 <= 0.55, `expected ghost-free |dF0/10ms| p90 <= 0.55 st, got ${d90.toFixed(3)}`);

  for (const render of [play, playImagination]) {
    const {sr, samples} = render(dst);
    assert.equal(sr, 48000);
    assert.ok(samples.every(Number.isFinite) && samples.some(x => Math.abs(x) > 0.1));
    const ac = measureAirCaress1D(samples, sr);
    assert.equal(ac.electricClickFlag, false);
    assert.ok(ac.caressScorePct >= 70, `expected AirCaress >= 70%, got ${ac.caressScorePct.toFixed(1)}%`);
  }
});
