// Run five existing lab engines, then use their audio as independent KOE1 probes.
// Do not use their PCM or the measured ranges in resolve().
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { synthKuda } from '../../../src/engines/kuda.mjs';
import { makeHitofude, SR } from '../../../src/engines/hitofude.mjs';
import { synthesize } from '../../../src/engines/hikkoshi.mjs';
import { synthHaruko } from '../../../src/engines/haruko.mjs';
import { synthChimera01 } from '../../../src/engines/chimera01.mjs';
import { encodeWav } from '../../../src/wav.mjs';
import { encodeWavToKoe, parseKoeBytes, renderKoeToWav } from '../../koe/src/koe_codec.mjs';
import { resolve } from './resolve.mjs';
import { audit } from './audit.mjs';

const [out, text = 'あした、すきなけしきをみにいこう。'] = process.argv.slice(2);
if (!out) throw new Error('Provide a fresh directory');
const direct = resolve(text);
mkdirSync(out);
const put = (name, data) => writeFileSync(join(out, name), data, { flag: 'wx' });

function wav(name, pcm, sr) {
  const report = audit(pcm, sr);
  const gain = Math.min(0.88 / report.peak, 0.065 / report.rms);
  put(
    name + '.wav',
    encodeWav(
      pcm.map((x) => x * gain),
      sr,
    ),
  );
  return { ...report, gain };
}
function describe(bytes) {
  const { frames, sr, totalSamples } = parseKoeBytes(bytes);
  const f = frames
    .map((t) => t.f0)
    .filter((x) => x > 0)
    .sort((a, b) => a - b);
  const f0Hz = [0.1, 0.5, 0.9].map((p) => f[Math.floor((f.length - 1) * p)] ?? null);
  return { sr, totalSamples, bytes: bytes.length, f0Hz, voicedFrames: f.length, frames: frames.length };
}
const probes = {};
function probe(name, bytes) {
  const { pcm, sr } = renderKoeToWav(bytes);
  put(name + '.koe', bytes);
  probes[name] = { ...describe(bytes), classic: wav(name + '-classic', pcm, sr) };
}
probe('direct', direct.bytes);
for (const routing of ['move', 'single']) probe(routing, resolve(text, { routing }).bytes);
probe('jet-off', resolve(text, { jet: 0 }).bytes);
for (const [name, synth] of Object.entries({
  kuda: synthKuda,
  hitofude: makeHitofude,
  hikkoshi: synthesize,
  haruko: synthHaruko,
  chimera: synthChimera01,
})) {
  const x = synth(text);
  const sr = name === 'hitofude' ? SR : (x.sr ?? x.sampleRate);
  if (!Number.isInteger(sr)) throw new Error('Missing sample rate for ' + name);
  const native = wav(name + '-native', x.samples, sr);
  probe(name, encodeWavToKoe(x.samples, sr));
  probes[name].native = native;
  if (probes[name].totalSamples !== x.samples.length) throw new Error('Length mismatch for ' + name);
}
put('probes.json', JSON.stringify({ text, probes }, null, 2));
console.table(
  Object.entries(probes).map(([name, p]) => ({
    name,
    sr: p.sr,
    bytes: p.bytes,
    medianHz: p.f0Hz[1],
    mimi: p.classic.mimi,
  })),
);
