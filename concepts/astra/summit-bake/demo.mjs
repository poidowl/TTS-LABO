import {BAKE_PROFILES, bake, play} from './bake.mjs';
import fs from 'node:fs';
const [mode, input, output, voice = 'mirai'] = process.argv.slice(2);
if (!input || !output || !['say','bake','play'].includes(mode)) {
  throw new Error("Usage: node demo.mjs say KANA out.koe [voice] | bake in.koe out.koe [voice] | play in.koe out.wav");
}
if (mode === 'say') {
  const {synthSolo02} = await import('../../../src/engines/solo02.mjs');
  const rate = BAKE_PROFILES[voice]?.rate ?? 1;
  fs.writeFileSync(output, bake(synthSolo02(input, {rate}).koe, voice), {flag:'wx'});
} else if (mode === 'bake') {
  fs.writeFileSync(output, bake(fs.readFileSync(input), voice), {flag:'wx'});
} else {
const {samples,sr}=play(fs.readFileSync(input));
const n=samples.length*2,b=Buffer.alloc(n+44);
b.write('RIFF'); b.writeUInt32LE(n+36,4); b.write('WAVEfmt ',8);
b.writeUInt32LE(16,16); b.writeUInt16LE(1,20); b.writeUInt16LE(1,22);
b.writeUInt32LE(sr,24); b.writeUInt32LE(sr*2,28);
b.writeUInt16LE(2,32); b.writeUInt16LE(16,34); b.write('data',36); b.writeUInt32LE(n,40);
samples.forEach((x,i)=>b.writeInt16LE(even(Math.fround(x*32767)),44+2*i));
fs.writeFileSync(output,b,{flag:'wx'});
function even(x){const n=Math.round(x);return n%2 && n-x===0.5?n-1:n;}
}
