import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const demo = fileURLToPath(new URL('../summit-bake/demo.mjs', import.meta.url));

function fixture(frames, sourceHz, hop = sourceHz / 100) {
  const koe = Buffer.alloc(16 + 52 * frames);
  koe.write('KOE1', 0, 'ascii');
  koe.writeUInt16LE(1, 4);
  koe.writeUInt32LE(sourceHz, 6);
  // The Bake player emits complete frames rather than trimming the final row.
  koe.writeUInt32LE(Math.max(0, frames * hop - 1), 10);
  koe.writeUInt16LE(hop, 14);
  for (let i = 0; i < frames; i++) {
    const offset = 16 + 52 * i;
    koe.writeUInt16LE((220 + i) * 32, offset);
    koe.fill(100, offset + 4, offset + 32);
  }
  return koe;
}

function play(t, koe) {
  const dir = mkdtempSync(join(tmpdir(), 'summit-formal-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = join(dir, 'probe.koe');
  const output = join(dir, 'probe.wav');
  writeFileSync(input, koe);
  const result = spawnSync(process.execPath, [demo, 'play', input, output],
    { encoding: 'utf8', timeout: 10000 });
  assert.ifError(result.error);
  return { result, output };
}

for (const [frames, sourceHz] of [[1, 24000], [2, 48000], [17, 44100]]) {
  test(`Bake CLI: ${frames} complete frames at ${sourceHz} Hz match the WAV layout model`, t => {
    const { result, output } = play(t, fixture(frames, sourceHz));
    assert.equal(result.status, 0, result.stderr);
    const wav = readFileSync(output);
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
    assert.equal(wav.toString('ascii', 8, 16), 'WAVEfmt ');
    assert.equal(wav.readUInt32LE(16), 16);
    assert.equal(wav.readUInt16LE(20), 1); // integer PCM
    assert.equal(wav.readUInt16LE(22), 1); // mono
    assert.equal(wav.readUInt32LE(24), 48000);
    assert.equal(wav.readUInt32LE(28), 96000);
    assert.equal(wav.readUInt16LE(32), 2); // block align
    assert.equal(wav.readUInt16LE(34), 16); // bits per sample
    assert.equal(wav.toString('ascii', 36, 40), 'data');
    assert.equal(wav.readUInt32LE(40), 960 * frames);
    assert.equal(wav.length - 44, 960 * frames);
    assert.equal(wav.readUInt32LE(4), wav.length - 8);
  });
}

for (const [label, koe, error] of [
  ['no rows', fixture(0, 24000), /complete, nonempty KOE1 frames/],
  ['partial row', fixture(2, 24000).subarray(0, -1), /complete, nonempty KOE1 frames/],
  ['wrong hop', fixture(1, 24000, 239), /Expected a 10 ms hop/],
]) {
  test(`Bake CLI rejects ${label} without writing a WAV`, t => {
    const { result, output } = play(t, koe);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, error);
    assert.equal(existsSync(output), false);
  });
}
