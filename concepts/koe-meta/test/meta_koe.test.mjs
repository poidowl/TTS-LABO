/**
 * meta_koe.test.mjs — 10-Suite Verification & Clean-Room Audit for koe-meta v0.6.0
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  compileExpr,
  inspectMetaKoeSchema,
  resolveMetaKoe,
  renderMetaKoeToWav,
  serializeKoe1ToText,
  roundtripWavViaBedrockKoe1,
  extractVoiceCssFromWav,
  parseKoeBytes,
  FRAME_BYTES,
  HEADER_BYTES
} from '../src/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, '..');

function audioStats(pcm) {
  let peak = 0, sumSq = 0, nanCount = 0;
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i];
    if (!Number.isFinite(v)) { nanCount++; continue; }
    const a = Math.abs(v);
    if (a > peak) peak = a;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, pcm.length));
  const rmsDb = 20 * Math.log10(rms + 1e-12);
  return { peak, rms, rmsDb, nanCount };
}

test('1. Safe Deterministic Pure-Math AST Evaluator (Zero eval / Unit literals / Acoustic functions)', () => {
  const fn = compileExpr('308Hz * 2^((-3.0 * nemuke + 2.0 * tere) / 12) + (nemuke > 0.5 ? 10 : 0)');
  const vAwake = fn({ nemuke: 0.0, tere: 0.0 });
  const vSleepy = fn({ nemuke: 1.0, tere: 0.0 });
  assert.ok(Math.abs(vAwake - 308.0) < 1e-6);
  assert.ok(vSleepy < 275.0 && vSleepy > 250.0);

  const fnMidi = compileExpr('mtof(69)');
  assert.ok(Math.abs(fnMidi({}) - 440.0) < 1e-6);

  const fnBump = compileExpr('bump(780, 780, 1.4, 18.0)');
  assert.ok(Math.abs(fnBump({}) - 18.0) < 1e-6);
});

test('2. Self-Describing Symbolic Ontology (Director Emotion 2D: nemuke, tere -> KOE1 -> WAV)', () => {
  const src = fs.readFileSync(path.join(PKG_ROOT, 'examples/01_sleepy_shy_ontology.koe'), 'utf8');
  const schema = inspectMetaKoeSchema(src);
  assert.equal(schema.mode, 'meta-symbolic');
  assert.equal(schema.numericAxes.length, 2);
  assert.equal(schema.numericAxes[0].name, 'nemuke');
  assert.equal(schema.numericAxes[1].name, 'tere');

  const out = renderMetaKoeToWav(src);
  assert.equal(out.sr, 24000);
  assert.equal(out.byteLength, HEADER_BYTES + out.frameCount * FRAME_BYTES);
  // Verify row 2 (sleepy) reduced to lower pitch & slower mora than row 1 (awake)
  assert.ok(out.traceRows[1].reduced.pitchHz < out.traceRows[0].reduced.pitchHz);
  assert.ok(out.traceRows[1].reduced.moraMs > out.traceRows[0].reduced.moraMs);

  const st = audioStats(out.pcm);
  assert.equal(st.nanCount, 0);
  assert.ok(st.peak > 0.15 && st.peak < 0.99, `Expected healthy peak, got ${st.peak}`);
});

test('3. Self-Describing Direct Spectral-Field Ontology (Phonetician F1/F2/F3 -> erb(f) & air(f) -> KOE1)', () => {
  const src = fs.readFileSync(path.join(PKG_ROOT, 'examples/02_formant_phonetician.koe'), 'utf8');
  const out = renderMetaKoeToWav(src);
  assert.equal(out.mode, 'meta-spectral');
  assert.equal(out.schema.hasErbField, true);
  assert.equal(out.schema.hasAirField, true);

  const parsed = parseKoeBytes(out.koeBytes);
  // Inspect active vowel /a/ frame (~120ms = frame 12) vs vowel /i/ frame (~310ms = frame 31)
  const frA = parsed.frames[12];
  const frI = parsed.frames[31];
  assert.ok(frA.f0 > 155 && frA.f0 < 185);
  assert.ok(frI.f0 > 180 && frI.f0 < 210);
  // /a/ has stronger mid-low F1 (~780Hz, band ~9) than /i/, while /i/ has stronger high F2 (~2300Hz, band ~18)
  assert.ok(frA.voicedDb[9] > frI.voicedDb[9] + 4.0);
  assert.ok(frI.voicedDb[18] > frA.voicedDb[18] + 3.0);

  const st = audioStats(out.pcm);
  assert.equal(st.nanCount, 0);
  assert.ok(st.peak > 0.12 && st.peak < 0.98);
});

test('4. 4-Axis Physiological Ontology (V, H, Y, F) & Spatial Game Ontology (distance_m, anger)', () => {
  const vhyf = renderMetaKoeToWav(fs.readFileSync(path.join(PKG_ROOT, 'examples/03_4axis_vhyf.koe'), 'utf8'));
  assert.equal(vhyf.mode, 'meta-symbolic');
  // Row 3 has V=0.05 (whisper), so voicing reduced <= 0.1
  assert.ok(vhyf.traceRows[2].reduced.voicing <= 0.1);
  assert.equal(audioStats(vhyf.pcm).nanCount, 0);

  const game = renderMetaKoeToWav(fs.readFileSync(path.join(PKG_ROOT, 'examples/04_spatial_anger_game.koe'), 'utf8'));
  // Far row (5.5m) has lower gainDb than near row (1.0m)
  assert.ok(game.traceRows[1].reduced.gainDb < game.traceRows[0].reduced.gainDb - 4.0);
  // Angry row (0.92) has higher shimmer than calm row (0.10)
  assert.ok(game.traceRows[2].reduced.shimmer > game.traceRows[0].reduced.shimmer * 2.0);
  assert.equal(audioStats(game.pcm).nanCount, 0);
});

test('5. Musical MIDI Singing Ontology (dt, midi, vib, vowel -> mtof(midi) portamento)', () => {
  const src = fs.readFileSync(path.join(PKG_ROOT, 'examples/05_midi_vocal_synth.koe'), 'utf8');
  const out = renderMetaKoeToWav(src);
  assert.equal(out.mode, 'meta-symbolic');
  assert.ok(Math.abs(out.traceRows[0].reduced.pitchHz - 440.0) < 0.2); // A4 = MIDI 69 = 440 Hz
  assert.ok(out.traceRows[4].reduced.pitchHz > 650.0); // E5 = MIDI 76 ~ 659.3 Hz
  const st = audioStats(out.pcm);
  assert.equal(st.nanCount, 0);
  assert.ok(st.peak > 0.10 && st.peak < 0.98);
});

test('6. Live Axis Slider Overrides (Delta Shift Mode vs Global Override Mode)', () => {
  const src = fs.readFileSync(path.join(PKG_ROOT, 'examples/01_sleepy_shy_ontology.koe'), 'utf8');
  const lockedAwake = resolveMetaKoe(src, { axisOverrides: { nemuke: 0.0, tere: 0.0 }, axisMode: 'override' });
  const lockedSleepy = resolveMetaKoe(src, { axisOverrides: { nemuke: 1.0, tere: 0.0 }, axisMode: 'override' });
  assert.ok(lockedSleepy.traceRows[0].reduced.moraMs > lockedAwake.traceRows[0].reduced.moraMs * 1.4);
  assert.ok(lockedSleepy.frameCount > lockedAwake.frameCount);
});

test('7. Headerless Zero-Ceremony Plain Text & KoeScript Full Compatibility', () => {
  const plain = renderMetaKoeToWav('おはよう！きょうも いい てんきやね！');
  assert.equal(plain.mode, 'koescript');
  assert.ok(plain.frameCount > 80);
  assert.equal(audioStats(plain.pcm).nanCount, 0);

  const ex6 = renderMetaKoeToWav(fs.readFileSync(path.join(PKG_ROOT, 'examples/06_plain_text_zero_header.koe'), 'utf8'));
  assert.equal(ex6.mode, 'koescript');
  assert.equal(audioStats(ex6.pcm).nanCount, 0);
});

test('8. Fixed Physical Bedrock Contract (.wav <=> KOE1 52B/10ms <=> .wav & @bedrock ASCII Armor)', () => {
  const synth = renderMetaKoeToWav(fs.readFileSync(path.join(PKG_ROOT, 'examples/02_formant_phonetician.koe'), 'utf8'));
  // Binary KOE1 passthrough
  const binPass = resolveMetaKoe(synth.koeBytes);
  assert.equal(binPass.mode, 'bedrock-koe1');
  assert.deepEqual(binPass.koeBytes, synth.koeBytes);

  // ASCII @bedrock roundtrip
  const asciiText = serializeKoe1ToText(synth.koeBytes);
  const asciiPass = resolveMetaKoe(asciiText);
  assert.equal(asciiPass.mode, 'bedrock-koe1');
  assert.deepEqual(asciiPass.koeBytes, synth.koeBytes);

  // .wav -> KOE1 -> .wav roundtrip + clean-room @voice CSS essence extraction
  const rt = roundtripWavViaBedrockKoe1(synth.pcm, synth.sr);
  assert.equal(rt.koeBytes.byteLength, synth.koeBytes.byteLength);
  const st = audioStats(rt.pcm);
  assert.equal(st.nanCount, 0);
  assert.ok(st.peak > 0.08 && st.peak < 0.99);

  const cssRes = extractVoiceCssFromWav(synth.pcm, synth.sr, 'formant_essence');
  assert.ok(cssRes.cssText.includes('@voice formant_essence'));
  assert.ok(cssRes.cssText.length < 450);
});

test('9. CLI End-to-End Verification (inspect & render with --set axis=val)', () => {
  const cliPath = path.join(PKG_ROOT, 'cli.mjs');
  const ex1 = path.join(PKG_ROOT, 'examples/01_sleepy_shy_ontology.koe');
  const jsonOut = execFileSync(process.execPath, [cliPath, 'inspect', ex1, '--set', 'tere=0.9', '--override-all'], {
    encoding: 'utf8'
  });
  const parsed = JSON.parse(jsonOut);
  assert.equal(parsed.mode, 'meta-symbolic');
  assert.equal(parsed.ontology, 'director-emotion-2d');
  assert.ok(parsed.tracePreview[0].inputs.tere > 0.89);
});

test('10. Strict Clean-Room Audit (Zero .wav files, Zero RIFF blobs, Zero third-party voice names)', () => {
  const forbiddenNames = [
    'voice' + 'vox',
    'zun' + 'damon',
    'met' + 'an',
    'tsumu' + 'gi',
    'hau',
    'ritsu',
    'himari',
    'sora_voice',
    'hiroshiba'
  ];

  function walk(dir) {
    const out = [];
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) out.push(...walk(full));
      else out.push(full);
    }
    return out;
  }

  const allFiles = walk(PKG_ROOT);
  assert.ok(allFiles.length >= 16);

  for (const f of allFiles) {
    const ext = path.extname(f).toLowerCase();
    assert.notEqual(ext, '.wav', `Forbidden embedded audio file found: ${f}`);
    assert.notEqual(ext, '.mp3', `Forbidden embedded audio file found: ${f}`);
    assert.notEqual(ext, '.ogg', `Forbidden embedded audio file found: ${f}`);

    const raw = fs.readFileSync(f);
    if (raw.length >= 12) {
      const head4 = raw.subarray(0, 4).toString('ascii');
      const wave4 = raw.subarray(8, 12).toString('ascii');
      assert.ok(!(head4 === 'RIFF' && wave4 === 'WAVE'), `Embedded RIFF WAVE header found in ${f}`);
    }

    const lowText = raw.toString('utf8').toLowerCase();
    assert.ok(!lowText.includes('data:' + 'audio/'), `Base64 audio data URI found in ${f}`);
    // Ignore this test file's own forbiddenNames array construction
    if (!f.endsWith('meta_koe.test.mjs')) {
      for (const bad of forbiddenNames) {
        if (bad === 'hau') continue; // avoid matching English substrings like 'exhaust'
        assert.ok(!lowText.includes(bad), `Forbidden third-party reference "${bad}" found in ${f}`);
      }
    }
  }
});
