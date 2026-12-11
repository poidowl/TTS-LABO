#!/usr/bin/env node
import fs from 'node:fs';
import {
  encodeWavToKoe,
  renderKoeToWav,
  parseKoeBytes,
  transformKoeBytes,
  KOE_SHADER_PRESETS,
  decodeRiffWav,
  encodeRiffWav16
} from './src/index.mjs';

function parseFlags(args) {
  const opts = {};
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--preset' && args[i + 1]) {
      const p = KOE_SHADER_PRESETS[args[++i]];
      if (!p) throw new Error(`Unknown preset: ${args[i]} (available: ${Object.keys(KOE_SHADER_PRESETS).join(', ')})`);
      Object.assign(opts, p);
    } else if (a === '--pitch' && args[i + 1]) opts.pitchSemi = parseFloat(args[++i]);
    else if (a === '--intonation' && args[i + 1]) opts.intonationScale = parseFloat(args[++i]);
    else if (a === '--tract' && args[i + 1]) opts.tractShiftErb = parseFloat(args[++i]);
    else if (a === '--silk' && args[i + 1]) opts.silkTiltDb = parseFloat(args[++i]);
    else if (a === '--whisper' && args[i + 1]) opts.whisperMix = parseFloat(args[++i]);
    else if (a === '--speed' && args[i + 1]) opts.speedRate = parseFloat(args[++i]);
    else positional.push(a);
  }
  return { positional, opts };
}

const { positional, opts } = parseFlags(process.argv.slice(2));
const [cmd, inPath, outPath] = positional;

if (!cmd || !inPath) {
  console.log([
    'koe-renderer v0.3.0 (KOE1 5.2 KB/s pure-JS codec & 1D renderer)',
    '',
    'Usage:',
    '  node cli.mjs encode <in.wav> [out.koe]',
    '  node cli.mjs transform <in.koe> <out.koe> [--preset cute_up] [--pitch +7] [--tract +2.2] [--silk +5] [--intonation 1.3] [--whisper 0..1|-1..0] [--speed 1.0]',
    '  node cli.mjs decode <in.koe> [out.wav]',
    '  node cli.mjs roundtrip <in.wav> [out.wav] [shader flags...]',
    '  node cli.mjs inspect <in.koe>'
  ].join('\n'));
  process.exit(1);
}

if (cmd === 'encode') {
  const { pcm, sr } = decodeRiffWav(fs.readFileSync(inPath));
  const koe = encodeWavToKoe(pcm, sr);
  const dst = outPath || inPath.replace(/\.wav$/i, '.koe');
  fs.writeFileSync(dst, koe);
  const dur = pcm.length / sr;
  console.log(`Encoded ${inPath} (${dur.toFixed(2)}s) -> ${dst} (${koe.byteLength} B, ${(koe.byteLength / dur / 1024).toFixed(2)} KB/s)`);
} else if (cmd === 'transform') {
  if (!outPath) throw new Error('transform requires <in.koe> <out.koe>');
  const src = new Uint8Array(fs.readFileSync(inPath));
  const edited = transformKoeBytes(src, opts);
  fs.writeFileSync(outPath, edited);
  console.log(`Transformed ${inPath} -> ${outPath} (${edited.byteLength} B)`);
} else if (cmd === 'decode') {
  const koe = new Uint8Array(fs.readFileSync(inPath));
  const { pcm, sr } = renderKoeToWav(koe);
  const dst = outPath || inPath.replace(/\.koe$/i, '.after.wav');
  fs.writeFileSync(dst, encodeRiffWav16(pcm, sr));
  console.log(`Rendered ${inPath} -> ${dst} (${(pcm.length / sr).toFixed(2)}s @ ${sr} Hz)`);
} else if (cmd === 'roundtrip') {
  const raw = fs.readFileSync(inPath);
  const { pcm, sr } = decodeRiffWav(raw);
  const koe0 = encodeWavToKoe(pcm, sr);
  const koe1 = transformKoeBytes(koe0, opts);
  const { pcm: rec } = renderKoeToWav(koe1);
  const dst = outPath || inPath.replace(/\.wav$/i, '.after.wav');
  fs.writeFileSync(dst, encodeRiffWav16(rec, sr));
  console.log(`Roundtrip: ${(raw.byteLength / 1024).toFixed(1)} KB (.wav) -> ${(koe1.byteLength / 1024).toFixed(2)} KB (.koe) -> ${dst}`);
} else if (cmd === 'inspect') {
  const meta = parseKoeBytes(new Uint8Array(fs.readFileSync(inPath)));
  const voiced = meta.frames.filter(f => f.f0 > 0);
  const f0s = voiced.map(f => f.f0).sort((a, b) => a - b);
  const dur = meta.totalSamples / meta.sr;
  console.log(JSON.stringify({
    magic: 'KOE1',
    version: meta.version,
    sampleRate: meta.sr,
    durationSec: +dur.toFixed(3),
    hopSamples: meta.hop,
    frames: meta.nFrames,
    voicedFrames: voiced.length,
    medianF0Hz: f0s.length ? +f0s[f0s.length >> 1].toFixed(1) : 0,
    bytes: meta.byteLength,
    rateKBps: +(meta.byteLength / dur / 1024).toFixed(2)
  }, null, 2));
} else {
  throw new Error(`Unknown command: ${cmd}`);
}
