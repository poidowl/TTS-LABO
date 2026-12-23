import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {encode132} from './encoder.mjs';
import decode from '../sparkless-connected.cjs';
import stock from '../sparkless.cjs';
import station from '../render.cjs';
import candidate from '../render-connected.cjs';
import interior from './breath.cjs';

const file=x=>fileURLToPath(new URL(x,import.meta.url));
const raw=x=>Buffer.from(x.buffer,x.byteOffset,x.byteLength);
const hash=x=>createHash('sha256').update(x).digest('hex');
const same=(x,y)=>assert(raw(x).equals(raw(y)));
const on={connectHarmonics:true};
assert.equal(hash(readFileSync(file('../sparkless.cjs'))),'18502b6774b24049b9fe75f1639c0f2fca37c8ddd73c2ca32b1cd7a9bb400a20');
const frame=(hz,amp=-32,ap=.08)=>{
 const row=Array.from({length:141},(_,k)=>-10*Math.log2(1+k*.2)+5*Math.cos(k*.6));
 row.splice(129,5,...Array(5).fill(ap));row[140]=amp;return {row,hz};
};
const pack=f=>Buffer.from(encode132(f));
const gap=[null,null,null];
const notes=Array.from({length:18},(_,j)=>frame(260+2.75*j,-36+j*.5));
const noise=[frame(239,-26,1),frame(301,-27,1),frame(270,-32,1)];
const test=pack([...gap,...noise,...notes,...gap,...notes,...noise,...gap]);
const original=Buffer.from(test);
for(const x of [-1,Infinity,NaN,'2'])assert.throws(()=>decode(test,{interiorBreathSwingDb:x}),RangeError);
const maskTest=pack([...gap,...noise,...notes,...gap,...notes,...noise,...gap]);
const maskInfo=interior(maskTest);
assert(maskInfo.changed>0);
same(decode(test,{glottalDepth:0}),decode(test,{glottalDepth:0,interiorBreathSwingDb:2}));
same(decode(test,{atomsOnly:true,connectHarmonics:true}),decode(test,{atomsOnly:true,connectHarmonics:true,interiorBreathSwingDb:2}));
const x=station(test), y=candidate(test);
same(x,decode(test));same(y,decode(test,on));
assert(!raw(x).equals(raw(y)));assert.equal(x.length,y.length);assert(y.every(Number.isFinite));
assert(test.equals(original));
same(y,execFileSync(process.execPath,[file('../render-connected.cjs')],{input:test}));
for(let i=240;i<x.length;i+=480)assert(Object.is(x[i],y[i]));
for(let i=0;i<x.length;i++){
 const k=Math.floor((i-240)/480);
 const joined=j=>j>=0&&j<test.readUInt32LE(12)&&test[18+j*132]&&test.readUInt16LE(16+j*132);
 if(!joined(k)||!joined(k+1))assert(Object.is(x[i],y[i]));
}
for (const opt of [{},{atomsOnly:true},{seed:301,glottalDepth:.18,restartAfterRest:false},
 {residualScale:1,plosiveGuard:false,glottalDepth:0}]){
 same(stock(test,opt),decode(test,{...opt,connectHarmonics:false}));
 const a=stock(test,opt), b=decode(test,{...opt,...on});
 const c=stock(test,{...opt,atomsOnly:true}), d=decode(test,{...opt,...on,atomsOnly:true});
 for(let i=0;i<a.length;i++){
  const error=Math.abs((a[i]-c[i])-(b[i]-d[i]));
  const rounding=(Math.abs(a[i])+Math.abs(b[i])+Math.abs(c[i])+Math.abs(d[i]))*2**-24;
  assert(error<=rounding+2e-15);
 }
}
for(const seq of [[null],gap,noise,[frame(257)], [frame(250),frame(500)], [frame(225),null,frame(257)]]){
 const b=pack(seq);same(station(b),candidate(b));
}
const rejected=pack([frame(260),frame(263)]);
const r=16+132+3;
rejected[r]=(rejected[r]+128)&255;
same(station(rejected),candidate(rejected));
for (const delta of [1,240,479]){
 const b=Buffer.from(test);
 b.writeUInt32LE(x.length-delta,8);
 same(y.subarray(0,y.length-delta),candidate(b));
}
assert.throws(()=>candidate(Buffer.alloc(9)));
assert.throws(()=>decode(Buffer.from('what-is-this-fs01'),on));
const check=(n)=>JSON.parse(execFileSync(process.execPath,[file(n)]));
const ideal=check('analytic.mjs');
for(const v of ideal){
 if(v.id==='constant')assert(v.after < -130);
 else assert(v.before-v.after>15,v.id);
}
const controls=check('vowels.mjs');
const gains=controls.map(x=>x.body.improvement).sort((a,b)=>a-b);
assert.equal(gains.length,150);assert(gains[0]>0);
console.log('PASS   ABI, input immutability, controls, gaps, boundary samples, residual, fallback, invalid inputs');
console.log('PASS   analytic signals',ideal.length,'/ 6');
console.log('PASS   controlled vowel trajectories',gains.length,'/ 150, median error reduction',((gains[74]+gains[75])/2).toFixed(3),'dB');
console.log('H1 alone improved in',controls.filter(x=>x.first.improvement>0).length,'/ 150');
