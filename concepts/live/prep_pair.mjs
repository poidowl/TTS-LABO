// Lux Japanese Speech Corpus (2025) by Lami, CC BY 4.0
// https://huggingface.co/datasets/Lami/Lux-Japanese-Speech-Corpus
// https://creativecommons.org/licenses/by/4.0/  ITA readings adapted to kana.
// node prep_pair.mjs M6|PC. Summary only. No audio files or atlas.
// Each row = [reading, Lux, procedural AKINA]. Each side =
// [valid windows, median D, strongest persistent change time ms,
//  original D there, min/max signed WTW delta over seeds 108..112].
// Fixed time axis per source. Never equate timestamps across speakers.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {encodeFs01,decodeFs01,downsample48kTo24k as half,
 computeEffectiveDimensionTrajectory as trajectory} from './fs01_d_metric.mjs';
const pin='e9690fb9e2c75db8ee3269b3e65316976d31d16b';
const items={
 '001':['おんなのこがきっきっうれしそう','05babbf23fadc77bcbfa220fe59aafffc9eac9c4e45fea3d7076674ca0dcb85a'],
 '011':['ろーかるろせんにわふぁんもおおい','097ffb2de137b5e07e02f5c0fe4278433d198e8e28fb499210fe972167608dd2'],
 '018':['もくひょうわいっとうしょうです','f51e096572b2cc4b739da00f77a6ad5ad84c6446fccc6e4df224624be9d62f7a'],
 '026':['さっそくめしつかいぜんいんにしらせましょう','c763da871ab207109ecb6bc6d45477275a7165bbbb2e487439befdfe6b3a2b58'],
 '029':['ろくすっぽきゅうけいをとらずはたらいた','720eaaf8ec3c22ffbf6423a1ce9ff22748d0aefb0d5fc57561f53167038d09b4'],
 '035':['せんせいわ、たったままにゅーすをみていました','7139d04a539c65fdbee0b85d2ff58db95e3ca2157b4c0f89a28a7ecde01b1db3'],
 '075':['ゆびをくわえてぴゅーとひとこえくちぶえをふいた','72b8247925f1bae1e257bbb76cedc4735273c0217e52bdfc59c8b09449c1380f'],
 '205':['うすづきのひかりがにわをてらす','9dd61b483619a12b766102d784fb0eff768ed8eba8d608ea6003ab860350e45c'],
 '225':['まっちょなだんせいわもてるそう','043a18316e9a93e32513807e2d8df7cbea8727b49a46dcd2638651da4092f324'],
};
const role=process.argv[2];
assert(['M6','PC'].includes(role));
function get(url,hash){
 const b=execFileSync('curl',['-q','-fsSL','--proto','=https','--max-time','20','--max-filesize','800000',url],{maxBuffer:810000,timeout:23000});
 assert.equal(createHash('sha256').update(b).digest('hex'),hash);
 return b;
}
const code=get('https://raw.githubusercontent.com/poidowl/Nice_boat_period/'+pin+'/mini_bunshinkyoku/src/kuda/akina.cjs',
 '46026970d4eb7dae65a66aab82c254b20a9411d1ebade59a44fa3623db3f6824')
 .toString().replace(/^var local = .*$/m,'var local = false;');
assert(code.includes('var local = false;'));
function pcm(b,k){
 assert(k<b.length && (b.length-k)%2===0);
 return Float64Array.from({length:(b.length-k)/2},(_,i)=>b.readInt16LE(k+2*i)/32768);
}
function prep(x){
 const score=encodeFs01(x),src=trajectory(x).points;
 const rt=[108,109,110,111,112].map(seed=>trajectory(decodeFs01(score,{seed})).points);
 const ds=[];
 let top=null,best=0;
 for(const [i,p] of src.entries()){
  if(p.missing||!p.independent)continue;
  const a=rt.map(r=>r[i]);
  if(a.some(q=>!q||q.missing||q.timeMs!==p.timeMs))continue;
  ds.push(p.d);
  const diff=a.map(q=>q.d-p.d),lo=Math.min(...diff),hi=Math.max(...diff);
  const strength=Math.max(lo,-hi);
  if(strength>best){best=strength;top=[p.timeMs,p.d,lo,hi];}
 }
 assert(ds.length);
 ds.sort((a,b)=>a-b);
 const m=ds.length>>1;
 return [ds.length,(ds[m]+ds[(ds.length-1)>>1])/2,...(top||[null,null,null,null])]
   .map(v=>v===null?null:+v.toFixed(4));
}
const rows=[];
for(const id of (role==='M6'?['205','001','018','029','075']:['205','011','026','035','225'])){
 const [kana,sha]=items[id];
 const wav=get('https://huggingface.co/datasets/Lami/Lux-Japanese-Speech-Corpus/resolve/main/data/raw/ita_recitation/RECITATION324_'+id+'.wav',sha);
 assert(wav.readUInt32LE(24)===96000 && wav.toString('ascii',36,40)==='data');
 const b=execFileSync(process.execPath,['-',kana],{input:code,timeout:15000,maxBuffer:4000000});
 const n=b.readUInt32LE();
 assert(n>0&&n%2===0);
 rows.push([id,prep(half(pcm(wav,44))),prep(pcm(b,4+n*4))]);
}
console.log(JSON.stringify({pin,role,rows}));
