// Read only pinned Git objects. No checkout or network access.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const [station] = process.argv.slice(2);
assert(station, 'Pass the path of the station Git repository');
const line = 'ほしのひかり、すこしずつ、ちかづいてきたよ。';
function read(repo, ref, path, digest) {
  const data = execFileSync('git', ['-C', repo, 'show', ref + ':' + path]);
  assert.equal(createHash('sha256').update(data).digest('hex'), digest);
  return data.toString();
}
const live = read(station, '8c1a44918a8d8e9dcc330acd76bcda24d315525e',
  'mini_bunshinkyoku/src/kuda/genesis_8519dac.cjs',
  '7306c1535738818bd2999733ec12667632ae47cbf14f444c43a5f0b5fdfb5f20');
const codec = 'neon/dm01/dm02_body_codec.mjs';
const parent = read(import.meta.dirname, 'bc13917ba7cb61fb16818ff4aa69eeeb9d7bf059', codec,
  '3a57a379e1d5679768c704e2cfb7f5ccb14b5380851e47ca4f4276b170890d61');
const next = read(import.meta.dirname, '92538892e4d7e332a48365b65de636cae015405d', codec,
  'edff24fefc97ea819f7a450efd1c47e9de6b92916cd9383c3a77246c81cdd0c9');
const head = live.split('const {pcm,dm02}=synthesizeDemonDm02(process.argv')[0];
assert(head.length < live.length);
const {pcm, dm02} = Function('line', head + '\nreturn synthesizeDemonDm02(line);')(line);
assert.equal(createHash('sha256').update(dm02).digest('hex'),
  '66dfefd3d77bd112948b146e98764c9851cdac40073953d1e28a5540ea17a039');
const K = 169920;
assert.equal(pcm.length, K);
function periodic(source) {
 const code=source.replaceAll('export ','')
 .replace('const vt = makeTractChain(sr);','$& const periodic=makeTractChain(sr);')
 .replaceAll(/updateTractChain\(vt, ([^;]+)\);/g,'$& updateTractChain(periodic, $1);')
 .replace(/const vtOut = stepTractChain\(vt, ePer \+ ([^;]+)\);/,'$& wave[baseIdx+s]=stepTractChain(periodic,ePer);')
 .replace('stepTractChain(vt, 0.0) +','(wave[baseIdx+s]=stepTractChain(periodic,0.0),stepTractChain(vt,0.0)) +');
 const wave=new Float64Array(K);
 Function('dm02','wave',code+'\ndecodeDm02(dm02,{seed:20260419});')(dm02,wave);
 return wave;
}
const a = periodic(parent), b = periodic(next);
const trumpet = b.map((v,i) => v-a[i]);
const full = Function('dm02', next.replaceAll('export ', '') +
  '\nreturn decodeDm02(dm02,{seed:20260419});')(dm02);
for (const x of [a,b,trumpet,full,pcm]) {
  assert.equal(x.length,K);
  assert(x.every(Number.isFinite));
  const buf = Buffer.alloc(K*8);
  x.forEach((v,i) => buf.writeDoubleLE(v,i*8));
  process.stdout.write(buf);
}
