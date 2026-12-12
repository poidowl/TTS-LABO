import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from './resolve.mjs';
import { parseKoeBytes, renderKoeToWav } from '../../koe/src/koe_codec.mjs';
import { renderKoeCarbon } from '../../../src/engines/carbon_koe.mjs';

const line = 'あした、すきなけしきをみにいこう。';
test('canonical KOE1, timing, deterministic bytes and two renderers', () => {
  const a = resolve(line),
    b = resolve(line);
  assert.deepEqual(a, b);
  const p = parseKoeBytes(a.bytes);
  assert.equal(p.sr, 24000);
  assert.equal(p.hop, 240);
  assert.equal(p.nFrames, Math.ceil(p.totalSamples / p.hop));
  assert.equal(a.bytes.length, 16 + p.nFrames * 52);
  for (const [fn, tail] of [
    [renderKoeToWav, 0],
    [renderKoeCarbon, 1440],
  ]) {
    const { pcm } = fn(a.bytes);
    assert.equal(pcm.length, p.totalSamples + tail);
    assert.ok(pcm.every(Number.isFinite) && pcm.some((x) => Math.abs(x) > 0.01));
  }
});
test('no release or frication on plain vowels, real closure on geminate', () => {
  const v = resolve('あーいーうーえーおー').trace;
  assert.equal(v.releases.length, 0);
  assert.ok(v.frames.every((x) => x.airPower === 0));
  const rel = (t) => resolve(t).trace.releases[0];
  assert.ok(rel('あった').closureMs > rel('あた').closureMs);
  assert.ok(rel('あた').power > rel('あだ').power);
  assert.ok(resolve('しゃしゅしょ').trace.frames.some((x) => x.airPower > 0));
});
test('no new phonation through a pause or devoiced /shi/', () => {
  const t = resolve('あした、いえ。').trace;
  for (const token of ['シ', '、']) {
    const frames = t.frames.filter((f) => t.moras[f.mora]?.t === token);
    assert.ok(frames.length > 0 && frames.every((x) => !x.f0));
    if (token === '、') assert.ok(frames.at(-1).load < frames[0].load);
  }
});
test('each ablation stays in its assigned KOE1 fields', () => {
  const full = resolve(line).bytes;
  for (const [name, allowed] of Object.entries({
    tract: (i) => i >= 4 && i < 32,
    jet: (i) => i === 2 || i >= 40,
    onset: (i) => i < 2,
    breath: (i) => i < 2 || (i >= 4 && i < 32) || i >= 40,
  })) {
    const off = resolve(line, { [name]: 0 }).bytes;
    let changes = 0;
    assert.equal(full.length, off.length);
    full.forEach((x, i) => {
      if (x !== off[i]) {
        assert.ok(i >= 16 && allowed((i - 16) % 52), name);
        changes++;
      }
    });
    assert.ok(changes > 0, name);
  }
});
test('mora pitch is local, unvoiced flag preserved', () => {
  const a = resolve('ねもたん'),
    b = resolve('ねもたん', { pitch: [0, 4, 0, 0] });
  assert.ok(b.trace.frames.some((f, i) => f.f0 > a.trace.frames[i].f0));
  a.trace.frames.forEach((f, i) => {
    const g = b.trace.frames[i];
    if (f.mora !== 1 || !f.f0) assert.equal(f.f0, g.f0);
    else assert.ok(Math.abs(f.f0 * 2 ** (4 / 12) - g.f0) < 0.05);
  });
});
test('errors are explicit', () => {
  for (const t of ['', '     ', 'っ', 'ABC', '🦉', 'あ'.repeat(401)]) assert.throws(() => resolve(t));
  for (const o of [{ hz: NaN }, { pitch: [1] }, { tract: -1 }, { jet: 2 }, { rates: 1 }])
    assert.throws(() => resolve(line, o));
});

test('one stop allocation for p/t/k, no change to affricates or duration', () => {
  for (const word of ['ぱ', 'た', 'き', 'っか']) {
    const a = resolve(word, { routing: 'move' }),
      b = resolve(word, { routing: 'single' });
    const power = (t) => t.trace.frames.reduce((s, x) => s + x.airPower, 0);
    assert.equal(a.trace.releases.length, 1);
    assert.ok(power(a) > 0 && Math.abs(power(a) - power(b)) < 1e-12);
    assert.ok(power(b) < power(resolve(word)));
    assert.equal(a.bytes.length, b.bytes.length);
    assert.notDeepEqual(a.bytes, b.bytes);
    assert.deepEqual(
      resolve(word, { jet: 0 }).bytes,
      resolve(word, { jet: 0, routing: 'single' }).bytes,
    );
  }
  for (const text of ['つち', 'あー', 'しゅう', 'まみむめも']) {
    assert.deepEqual(resolve(text).bytes, resolve(text, { routing: 'single' }).bytes);
  }
  assert.throws(() => resolve('あ', { routing: 'wrong' }));
});
test('known readings, fullwidth punctuation and whitespace', () => {
  assert.equal(resolve('明日').trace.reading, 'あした');
  assert.deepEqual(resolve('あ、い').bytes, resolve('あ\nい').bytes);
  assert.deepEqual(resolve('あ？').bytes, resolve('あ?').bytes);
  assert.throws(() => resolve('あ龘'));
});
