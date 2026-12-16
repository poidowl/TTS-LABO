// Synthetic carrier probes. No audio assets, trace files or project dependencies.
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {renderKoe1Crystal48k as play} from './neon/solo02_kawaii/crystal_koe1_renderer.mjs';
import {renderKoe1Crystal48k as stock} from './neon/solo02_kawaii/original.mjs';
import {encodeWavToKoe as encode} from './concepts/koe/src/koe_codec.mjs';

// Instrument the actual post-fade oscillator loop in the disposable test tree.
const equalPcm = (a,b) => assert(Buffer.from(a.buffer).equals(Buffer.from(b.buffer)), "PCM differs");
const dir = './neon/solo02_kawaii/';
const src = readFileSync(dir + 'crystal_koe1_renderer.mjs', 'utf8');
const terms = /voicedSample \+= (.*?) \* Math\.cos\(ph\);/g;
assert.equal([...src.matchAll(terms)].length, 2);
writeFileSync(dir + 'trace.mjs', src.replace(terms,
  '$& opts.observe(h*f0Inst, ($1)*vGate);'));
const {renderKoe1Crystal48k:trace} = await import(dir + 'trace.mjs');

function measure(data, options, edge) {
  let above = 0, overNyquist = 0, top = 0, total = 0;
  const observed = trace(data, {...options, observe(f, a) {
    if (a === 0) return;
    top = Math.max(top, f);
    if (f > edge) above += a*a;
    if (f > 24000) overNyquist += a*a;
    total += a*a;
  }}).samples;
  equalPcm(observed, play(data, options).samples);
  assert(total > 0);
  return {topHz:Math.round(top), beyondEdge:above/total, above24k:overNyquist/total};
}

for (const sr of [16000, 24000, 48000]) for (const f of [375, 400]) {
  const pcm = Float32Array.from({length:sr/4}, (_, i) => {
    const w = 2*Math.PI*f*i/sr;
    const h = Math.floor(Math.min(.47*sr, 10900)/f);
    return .3*Math.sin(w) + .08*Math.sin(h*w);
  });
  const z = encode(pcm,sr,{force:new Float64Array(25).fill(f)});
  const opt = {iqrScale:1, readLowPhase:true};
  const edge = Math.min(.47*sr,10900);
  equalPcm(play(z).samples, stock(z).samples);
  const a = measure(z,opt,edge);
  const b = measure(z,{...opt,boundCarriers:true},edge);
  assert(a.beyondEdge > 0 && b.beyondEdge === 0);
  equalPcm(play(z,opt).samples, play(z,{...opt,guardCarriers:true}).samples);
  console.log('steady', sr, f, a,b);
  // Stress the renderer with a deliberate jump, independently of pitch tracking.
  const dv = new DataView(z.buffer);
  for(let i=0; i<25; i++) dv.setUint16(16+i*52,(i<12 ? 250 : 600)*32,true);
  const c = measure(z,opt,edge);
  const d = measure(z,{...opt,guardCarriers:true},edge);
  assert(c.above24k > 0 && d.topHz <= 22080 && d.above24k === 0);
  assert(d.beyondEdge > 0);
  equalPcm(play(z).samples, stock(z).samples);
  console.log('jump', sr, f,c,d);
}
