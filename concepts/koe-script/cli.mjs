#!/usr/bin/env node
/**
 * cli.mjs — koe-script v0.8.0 Unified Command-Line Interface (Air Tracer × KoeScript × Inverse Acoustics × KOE1 v2)
 */
import fs from 'node:fs';
import {
  renderKoeScriptToWav,
  compileKoeScript,
  encodeWavToKoe,
  renderKoeToWav,
  KOE_SHADER_PRESETS,
  parseKoeBytes,
  extractVoiceCssFromWav,
  extractVoiceCssFromKoe,
  inverseAirTraceWavToWav,
  decodeRiffWav,
  encodeRiffWav16
} from './src/index.mjs';

function parseArgs(argv) {
  const opts = { shader: {}, engine: 'air', registerMode: 'auto' };
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--css' && argv[i + 1]) opts.cssPath = argv[++i];
    else if (a === '--voice' && argv[i + 1]) opts.defaultVoiceId = argv[++i];
    else if (a === '--engine' && argv[i + 1]) opts.engine = argv[++i];
    else if (a === '--register' && argv[i + 1]) opts.registerMode = argv[++i];
    else if (a === '--name' && argv[i + 1]) opts.extractName = argv[++i];
    else if (a === '--preset' && argv[i + 1]) Object.assign(opts.shader, KOE_SHADER_PRESETS[argv[++i]] || {});
    else if (a === '--pitch' && argv[i + 1]) opts.shader.pitchSemi = parseFloat(argv[++i]);
    else if (a === '--tract' && argv[i + 1]) opts.shader.tractShiftErb = parseFloat(argv[++i]);
    else if (a === '--tract-cm' && argv[i + 1]) opts.targetTractCm = parseFloat(argv[++i]);
    else if (a === '--silk' && argv[i + 1]) opts.shader.silkTiltDb = parseFloat(argv[++i]);
    else if (a === '--whisper' && argv[i + 1]) opts.shader.whisperMix = parseFloat(argv[++i]);
    else if (a === '--speed' && argv[i + 1]) opts.shader.speedRate = parseFloat(argv[++i]);
    else if (a === '--motion' && argv[i + 1]) opts.motionPath = argv[++i];
    else if (a === '--no-solver') opts.enableSolver = false;
    else pos.push(a);
  }
  return { pos, opts };
}

const { pos, opts } = parseArgs(process.argv.slice(2));
const [cmd, arg1, arg2] = pos;

if (!cmd || !arg1) {
  console.log([
    'koe-script v0.8.0 — 24セル1Dエアトレーサ × CT/TAレジスタ × 声のCSS × インバースWTW × KOE1 v2 (Clean-Room Pure JS)',
    '',
    'Commands:',
    '  node cli.mjs render <script.koes> [out.wav|out.koe] [--engine air|air-koe1|resolver] [--register auto|head|falsetto|chest]',
    '  node cli.mjs say "<セリフ / KoeScript>" [out.wav|out.koe] [--voice hikari] [--engine air]',
    '  node cli.mjs inverse-wtw <in.wav> [out.wav] [--tract-cm 14.6] [--pitch +4] [--register auto] [--motion motion.json]',
    '  node cli.mjs extract-css <in.wav|in.koe> [out.css] [--name my_voice]',
    '  node cli.mjs inspect-kf <script.koes> [--css style.css]',
    '  node cli.mjs encode <in.wav> [out.koe]',
    '  node cli.mjs decode <in.koe> [out.wav]'
  ].join('\n'));
  process.exit(1);
}

const cssText = opts.cssPath ? fs.readFileSync(opts.cssPath, 'utf8') : '';

if (cmd === 'render' || cmd === 'say') {
  const scriptText = cmd === 'render' ? fs.readFileSync(arg1, 'utf8') : arg1;
  const dst = arg2 || (cmd === 'render' ? arg1.replace(/\.koes$/i, '.wav') : 'say.wav');
  const res = renderKoeScriptToWav(scriptText, cssText, opts);
  if (dst.toLowerCase().endsWith('.koe')) {
    fs.writeFileSync(dst, res.shadedKoeBytes);
  } else {
    fs.writeFileSync(dst, res.wavBytes);
  }
  console.log(`Rendered [engine=${res.engine}] (${res.keyframes.length} vector KFs -> ${parseKoeBytes(res.shadedKoeBytes).nFrames} KOE1 frames, devoiced=${res.devoicedCount}) -> ${dst} (${(res.pcm.length / res.sr).toFixed(2)}s)`);
} else if (cmd === 'inverse-wtw') {
  const raw = fs.readFileSync(arg1);
  const dst = arg2 || arg1.replace(/\.wav$/i, '_air_wtw.wav');
  const inv = inverseAirTraceWavToWav(raw, 24000, {
    targetTractCm: opts.targetTractCm,
    pitchShiftSemi: opts.shader.pitchSemi || 0.0,
    registerMode: opts.registerMode
  });
  fs.writeFileSync(dst, inv.wavBytes);
  if (opts.motionPath) fs.writeFileSync(opts.motionPath, JSON.stringify(inv.motion, null, 2));
  console.log(JSON.stringify({ version: '0.8.0', dst, metrics: inv.metrics }, null, 2));
} else if (cmd === 'inspect-kf') {
  const scriptText = fs.readFileSync(arg1, 'utf8');
  const comp = compileKoeScript(scriptText, cssText, opts.defaultVoiceId || 'hikari');
  console.log(JSON.stringify({
    version: '0.8.0',
    totalDurationMs: +comp.totalDurationMs.toFixed(1),
    keyframeCount: comp.keyframes.length,
    devoicedCount: comp.devoicedCount,
    fujisakiPhrasesCount: comp.fujisakiPhrases.length,
    equivalentKoe1Frames: Math.ceil(comp.totalDurationMs / 10),
    keyframes: comp.keyframes.slice(0, 30).map(k => ({
      dtMs: +k.dtMs.toFixed(1), kind: k.kind, shape: `${k.vowelStart}->${k.vowelEnd}`,
      f0: `${Math.round(k.f0StartHz)}->${Math.round(k.f0EndHz)}Hz`, label: k.sourceLabel
    }))
  }, null, 2));
} else if (cmd === 'extract-css') {
  const raw = new Uint8Array(fs.readFileSync(arg1));
  if (raw.byteLength < 4) throw new Error('Input file too short (< 4 bytes)');
  const stem = (opts.extractName || arg1.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '') || 'extracted');
  const magic = String.fromCharCode(raw[0], raw[1], raw[2], raw[3]);
  const res = magic === 'KOE1'
    ? extractVoiceCssFromKoe(raw, stem)
    : (() => { const w = decodeRiffWav(raw); return extractVoiceCssFromWav(w.pcm, w.sr, stem); })();
  if (arg2) fs.writeFileSync(arg2, res.cssText + '\n');
  console.log(res.cssText);
} else if (cmd === 'encode') {
  const { pcm, sr } = decodeRiffWav(fs.readFileSync(arg1));
  const koe = encodeWavToKoe(pcm, sr);
  const dst = arg2 || arg1.replace(/\.wav$/i, '.koe');
  fs.writeFileSync(dst, koe);
  console.log(`Encoded ${arg1} -> ${dst} (${koe.byteLength} B)`);
} else if (cmd === 'decode') {
  const { pcm, sr } = renderKoeToWav(new Uint8Array(fs.readFileSync(arg1)));
  const dst = arg2 || arg1.replace(/\.koe$/i, '.wav');
  fs.writeFileSync(dst, encodeRiffWav16(pcm, sr));
  console.log(`Decoded ${arg1} -> ${dst}`);
} else {
  throw new Error(`Unknown command: ${cmd}`);
}
