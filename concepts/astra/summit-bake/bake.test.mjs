import test from 'node:test';
import assert from 'node:assert/strict';
import {synthSolo02} from '../../../src/engines/solo02.mjs';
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
