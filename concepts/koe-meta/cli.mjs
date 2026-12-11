#!/usr/bin/env node
/**
 * cli.mjs — koe-meta v0.6.0 Unified Command-Line Interface (100% Clean-Room Pure JS)
 * Resolves ANY .koe (KOE1 binary, @axes+@reduce self-describing .koe, or plain KoeScript) -> KOE1 / .wav
 */
import fs from 'node:fs';
import {
  inspectMetaKoeSchema,
  resolveMetaKoe,
  renderMetaKoeToWav,
  serializeKoe1ToText,
  encodeWavToKoe,
  renderKoeToWav,
  transformKoeBytes,
  KOE_SHADER_PRESETS,
  parseKoeBytes,
  extractVoiceCssFromWav,
  extractVoiceCssFromKoe,
  decodeRiffWav,
  encodeRiffWav16
} from './src/index.mjs';

function parseArgs(argv) {
  const opts = { shader: {}, axisOverrides: {}, axisMode: 'delta' };
  const pos = [];
  let hasShader = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--css' && argv[i + 1]) opts.voiceCssText = fs.readFileSync(argv[++i], 'utf8');
    else if (a === '--voice' && argv[i + 1]) opts.defaultVoiceId = argv[++i];
    else if (a === '--name' && argv[i + 1]) opts.extractName = argv[++i];
    else if (a === '--set' && argv[i + 1]) {
      const kv = argv[++i];
      const eq = kv.indexOf('=');
      if (eq > 0) {
        const k = kv.slice(0, eq).trim();
        const vRaw = kv.slice(eq + 1).trim();
        const vNum = Number(vRaw);
        opts.axisOverrides[k] = Number.isFinite(vNum) && vRaw !== '' ? vNum : vRaw;
      }
    }
    else if (a === '--override-all') opts.axisMode = 'override';
    else if (a === '--preset' && argv[i + 1]) { Object.assign(opts.shader, KOE_SHADER_PRESETS[argv[++i]] || {}); hasShader = true; }
    else if (a === '--pitch' && argv[i + 1]) { opts.shader.pitchSemi = parseFloat(argv[++i]); hasShader = true; }
    else if (a === '--tract' && argv[i + 1]) { opts.shader.tractShiftErb = parseFloat(argv[++i]); hasShader = true; }
    else if (a === '--silk' && argv[i + 1]) { opts.shader.silkTiltDb = parseFloat(argv[++i]); hasShader = true; }
    else if (a === '--whisper' && argv[i + 1]) { opts.shader.whisperMix = parseFloat(argv[++i]); hasShader = true; }
    else if (a === '--speed' && argv[i + 1]) { opts.shader.speedRate = parseFloat(argv[++i]); hasShader = true; }
    else if (a === '--no-solver') opts.enableSolver = false;
    else if (a === '--ascii-bedrock') opts.asciiBedrock = true;
    else pos.push(a);
  }
  opts.hasShader = hasShader;
  return { pos, opts };
}

function readKoeInput(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length >= 4 && buf[0] === 0x4b && buf[1] === 0x4f && buf[2] === 0x45 && buf[3] === 0x31) {
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  return buf.toString('utf8');
}

const { pos, opts } = parseArgs(process.argv.slice(2));
const [cmd, arg1, arg2] = pos;

if (!cmd || !arg1) {
  console.log([
    'koe-meta v0.6.0 — 自己記述型 .koe メタリゾルバ & 声レンダラ (100% Clean-Room Pure JS)',
    '',
    'Commands:',
    '  node cli.mjs render <in.koe> [out.wav|out.koe] [--set axis=val] [--override-all] [--pitch +2]',
    '  node cli.mjs inspect <in.koe> [--set axis=val]',
    '  node cli.mjs say "<セリフ / 自己記述.koe>" [out.wav|out.koe] [--voice hikari]',
    '  node cli.mjs encode <in.wav> [out.koe] [--ascii-bedrock]',
    '  node cli.mjs decode <in.koe> [out.wav]',
    '  node cli.mjs extract-css <in.wav|in.koe> [out.css] [--name my_voice]'
  ].join('\n'));
  process.exit(1);
}

if (cmd === 'render' || cmd === 'say') {
  const input = cmd === 'render' ? readKoeInput(arg1) : arg1;
  const dst = arg2 || (cmd === 'render' ? arg1.replace(/\.(koe|koes|txt)$/i, '') + '.wav' : 'say.wav');
  const res = resolveMetaKoe(input, opts);
  const finalKoe = opts.hasShader ? transformKoeBytes(res.koeBytes, opts.shader) : res.koeBytes;

  if (dst.toLowerCase().endsWith('.koe')) {
    if (opts.asciiBedrock) fs.writeFileSync(dst, serializeKoe1ToText(finalKoe) + '\n', 'utf8');
    else fs.writeFileSync(dst, finalKoe);
    console.log(`Resolved [${res.mode} / ${res.ontology}] -> ${dst} (${finalKoe.byteLength} B KOE1, ${res.frameCount} frames)`);
  } else {
    const wav = renderKoeToWav(finalKoe);
    fs.writeFileSync(dst, encodeRiffWav16(wav.pcm, wav.sr));
    console.log(`Rendered [${res.mode} / ${res.ontology}] -> ${dst} (${(wav.pcm.length / wav.sr).toFixed(2)}s @ ${wav.sr}Hz, KOE1=${finalKoe.byteLength} B)`);
  }
} else if (cmd === 'inspect') {
  const input = readKoeInput(arg1);
  const res = resolveMetaKoe(input, opts);
  console.log(JSON.stringify({
    mode: res.mode,
    ontology: res.ontology,
    axes: res.schema.axes || [],
    hasErbField: !!res.schema.hasErbField,
    hasAirField: !!res.schema.hasAirField,
    frameCount: res.frameCount,
    koe1Bytes: res.byteLength,
    durationMs: res.totalDurationMs,
    kbps: res.kbps,
    tracePreview: (res.traceRows || []).slice(0, 12)
  }, null, 2));
} else if (cmd === 'encode') {
  const { pcm, sr } = decodeRiffWav(fs.readFileSync(arg1));
  const koe = encodeWavToKoe(pcm, sr);
  const dst = arg2 || arg1.replace(/\.wav$/i, '.koe');
  if (opts.asciiBedrock) {
    fs.writeFileSync(dst, serializeKoe1ToText(koe, `Encoded from ${arg1}`) + '\n', 'utf8');
  } else {
    fs.writeFileSync(dst, koe);
  }
  console.log(`Encoded ${arg1} -> ${dst} (${koe.byteLength} B KOE1, ${parseKoeBytes(koe).nFrames} frames)`);
} else if (cmd === 'decode') {
  const input = readKoeInput(arg1);
  const wav = renderMetaKoeToWav(input, opts);
  const dst = arg2 || arg1.replace(/\.koe$/i, '.wav');
  fs.writeFileSync(dst, encodeRiffWav16(wav.pcm, wav.sr));
  console.log(`Decoded [${wav.mode}] ${arg1} -> ${dst} (${(wav.pcm.length / wav.sr).toFixed(2)}s)`);
} else if (cmd === 'extract-css') {
  const raw = new Uint8Array(fs.readFileSync(arg1));
  const stem = (opts.extractName || arg1.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '') || 'extracted');
  const magic = String.fromCharCode(raw[0], raw[1], raw[2], raw[3]);
  const res = magic === 'KOE1'
    ? extractVoiceCssFromKoe(raw, stem)
    : (() => { const w = decodeRiffWav(raw); return extractVoiceCssFromWav(w.pcm, w.sr, stem); })();
  if (arg2) fs.writeFileSync(arg2, res.cssText + '\n', 'utf8');
  console.log(res.cssText);
} else {
  throw new Error(`Unknown command: ${cmd}`);
}
