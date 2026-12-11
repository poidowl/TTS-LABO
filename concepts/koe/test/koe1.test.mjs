import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  encodeWavToKoe,
  renderKoeToWav,
  parseKoeBytes,
  transformKoeBytes,
  KOE_SHADER_PRESETS,
  decodeRiffWav,
  encodeRiffWav16,
  HEADER_BYTES,
  FRAME_BYTES
} from '../src/index.mjs';

test('1. KOE1 binary header & 52-byte frame contract', () => {
  const sr = 24000;
  const pcm = new Float32Array(sr);
  for (let n = 0; n < sr; n++) {
    const t = n / sr;
    pcm[n] = 0.20 * Math.sin(2*Math.PI*220*t) + 0.12 * Math.sin(2*Math.PI*440*t+0.3) + 0.08 * Math.sin(2*Math.PI*660*t+0.7) + 0.05 * Math.sin(2*Math.PI*880*t+1.1) + 0.03 * Math.sin(2*Math.PI*1100*t+1.5);
  }
  const koe = encodeWavToKoe(pcm, sr);
  assert.equal(koe.byteLength, HEADER_BYTES + 100 * FRAME_BYTES);
  const meta = parseKoeBytes(koe);
  assert.equal(meta.nFrames, 100);
  assert.equal(meta.sr, sr);
  const { pcm: rec } = renderKoeToWav(koe);
  assert.equal(rec.length, pcm.length);
  const rmsOrig = Math.sqrt(pcm.reduce((a, b) => a + b * b, 0) / pcm.length);
  const rmsRec = Math.sqrt(rec.reduce((a, b) => a + b * b, 0) / rec.length);
  assert.ok(Math.abs(20 * Math.log10(rmsRec / rmsOrig)) < 1.5);
});

test('2. Temporal phase smoothness (zero >0.6 rad lowPhase whips on steady voiced signal)', () => {
  const sr = 24000;
  const pcm = new Float32Array(sr);
  for (let n = 0; n < sr; n++) {
    const t = n / sr;
    const f0 = 260 + 20 * Math.sin(2 * Math.PI * 3 * t);
    pcm[n] = 0.22 * Math.sin(2 * Math.PI * f0 * t) + 0.11 * Math.cos(4 * Math.PI * f0 * t);
  }
  const meta = parseKoeBytes(encodeWavToKoe(pcm, sr));
  let jumps = 0;
  for (let k = 1; k < meta.nFrames - 1; k++) {
    if (meta.frames[k].f0 > 0 && meta.frames[k + 1].f0 > 0) {
      for (let m = 0; m < 8; m++) {
        let d = meta.frames[k + 1].lowPhase[m] - meta.frames[k].lowPhase[m];
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        if (Math.abs(d) > 0.65) jumps++;
      }
    }
  }
  assert.equal(jumps, 0);
});

test('3. Unvoiced broadband noise Parseval calibration (< 1.5 dB drift)', () => {
  const sr = 24000;
  const pcm = new Float32Array(sr);
  let seed = 0x12345678;
  for (let n = 0; n < sr; n++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    pcm[n] = (((seed >>> 8) / 16777216.0) - 0.5) * 0.25;
  }
  const koe = encodeWavToKoe(pcm, sr);
  const { pcm: rec } = renderKoeToWav(koe);
  const rmsOrig = Math.sqrt(pcm.reduce((a, b) => a + b * b, 0) / pcm.length);
  const rmsRec = Math.sqrt(rec.reduce((a, b) => a + b * b, 0) / rec.length);
  assert.ok(Math.abs(20 * Math.log10(rmsRec / rmsOrig)) < 1.5);
});

test('4. .koe -> .koe shader presets (identity, cute_up, to_whisper, voice_inject, speedRate)', () => {
  const sr = 24000;
  const pcm = new Float32Array(Math.floor(sr * 0.5));
  for (let n = 0; n < pcm.length; n++) {
    const t = n / sr;
    pcm[n] = 0.2 * Math.sin(2 * Math.PI * 180 * t) + 0.08 * Math.sin(2 * Math.PI * 540 * t);
  }
  const koe = encodeWavToKoe(pcm, sr);

  // Identity is byte-exact
  const idKoe = transformKoeBytes(koe, KOE_SHADER_PRESETS.identity);
  assert.deepEqual(idKoe, koe);

  // Cute shift raises F0
  const cuteKoe = transformKoeBytes(koe, KOE_SHADER_PRESETS.cute_up);
  const origF0 = parseKoeBytes(koe).frames[20].f0;
  const cuteF0 = parseKoeBytes(cuteKoe).frames[20].f0;
  assert.ok(cuteF0 > origF0 * 1.35);

  // Pure whisper clears F0 to 0 while keeping finite acoustic energy
  const whKoe = transformKoeBytes(koe, KOE_SHADER_PRESETS.to_whisper);
  assert.equal(parseKoeBytes(whKoe).frames[20].f0, 0);
  const { pcm: whPcm } = renderKoeToWav(whKoe);
  assert.ok(whPcm.every(Number.isFinite));

  // Voice injection restores F0 > 0 on unvoiced whisper .koe
  const injKoe = transformKoeBytes(whKoe, KOE_SHADER_PRESETS.voice_inject);
  assert.ok(parseKoeBytes(injKoe).frames[20].f0 > 100);

  // Speed 1.5x shortens rendered duration cleanly
  const fastKoe = transformKoeBytes(koe, { speedRate: 1.5 });
  const { pcm: fastPcm } = renderKoeToWav(fastKoe);
  assert.ok(Math.abs(fastPcm.length - pcm.length / 1.5) < 300);
});

test('5. CLI encode -> transform -> decode -> inspect roundtrip', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'koe-cli-'));
  const inWav = path.join(tmp, 'in.wav');
  const midKoe = path.join(tmp, 'mid.koe');
  const edKoe = path.join(tmp, 'ed.koe');
  const outWav = path.join(tmp, 'out.wav');

  const sr = 24000;
  const pcm = new Float32Array(12000);
  for (let i = 0; i < pcm.length; i++) pcm[i] = 0.2 * Math.sin((2 * Math.PI * 200 * i) / sr);
  fs.writeFileSync(inWav, encodeRiffWav16(pcm, sr));

  const cliPath = new URL('../cli.mjs', import.meta.url).pathname;
  execFileSync(process.execPath, [cliPath, 'encode', inWav, midKoe]);
  execFileSync(process.execPath, [cliPath, 'transform', midKoe, edKoe, '--preset', 'cute_up']);
  execFileSync(process.execPath, [cliPath, 'decode', edKoe, outWav]);
  const infoJson = execFileSync(process.execPath, [cliPath, 'inspect', edKoe], { encoding: 'utf8' });
  const info = JSON.parse(infoJson);
  assert.equal(info.magic, 'KOE1');
  assert.ok(fs.existsSync(outWav));
  const decoded = decodeRiffWav(fs.readFileSync(outWav));
  assert.equal(decoded.pcm.length, pcm.length);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('6. Header validation: truncated header, unsupported version, bad sampleRate / hop are rejected', () => {
  const sr = 24000;
  const pcm = new Float32Array(2400);
  for (let i = 0; i < pcm.length; i++) pcm[i] = 0.2 * Math.sin((2 * Math.PI * 200 * i) / sr);
  const good = encodeWavToKoe(pcm, sr);
  const withField = (off, kind, v) => {
    const b = good.slice();
    const dv = new DataView(b.buffer);
    if (kind === 16) dv.setUint16(off, v, true); else dv.setUint32(off, v, true);
    return b;
  };
  for (const len of [0, 3, 10, 15]) {
    assert.throws(() => parseKoeBytes(good.slice(0, len)), /Truncated \.koe|Invalid \.koe magic/);
  }
  assert.throws(() => parseKoeBytes(withField(4, 16, 2)), /Unsupported \.koe version/);
  assert.throws(() => renderKoeToWav(withField(4, 16, 0)), /Unsupported \.koe version/);
  assert.throws(() => renderKoeToWav(withField(6, 32, 0)), /Invalid \.koe sampleRate/);
  assert.throws(() => renderKoeToWav(withField(6, 32, 0xffffffff)), /Invalid \.koe sampleRate/);
  assert.throws(() => renderKoeToWav(withField(14, 16, 0)), /Invalid \.koe hopSamples/);
  assert.throws(() => renderKoeToWav(withField(10, 32, 0xffffffff)), /Invalid \.koe totalSamples/);
  // Valid files still parse and render unchanged
  assert.equal(parseKoeBytes(good).nFrames, 10);
  assert.equal(renderKoeToWav(good).pcm.length, pcm.length);
});

test('7. Header-only .koe (0 frames) renders silence instead of crashing', () => {
  const hdr = new Uint8Array(HEADER_BYTES);
  const dv = new DataView(hdr.buffer);
  for (let i = 0; i < 4; i++) hdr[i] = 'KOE1'.charCodeAt(i);
  dv.setUint16(4, 1, true);
  dv.setUint32(6, 24000, true);
  dv.setUint32(10, 2400, true);
  dv.setUint16(14, 240, true);
  assert.equal(parseKoeBytes(hdr).nFrames, 0);
  const r = renderKoeToWav(hdr);
  assert.equal(r.pcm.length, 2400);
  assert.equal(r.sr, 24000);
  assert.ok(r.pcm.every((v) => v === 0));
  // Shader on a frame-less .koe stays frame-less and still renders silence
  const ed = transformKoeBytes(hdr, { pitchSemi: 2 });
  assert.equal(renderKoeToWav(ed).pcm.length > 0, true);
});
