// Host AKINA trial. Only the pinned public procedural grammar, never a local atlas.
// Usage: node nuku.mjs A|B [previous winning T in ms] [step in ms]
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const [part,center='30',stride='10']=process.argv.slice(2);
assert(['A','B'].includes(part));
const pin='e30e5d73756c10029b0cc248a7565d34ffd3a90b';
const url='https://raw.githubusercontent.com/poidowl/Nice_boat_period/'+pin+'/mini_bunshinkyoku/src/kuda/akina.cjs';
const source=execFileSync('curl',['-q','-fsSL','--max-time','30','--proto','=https',url]).toString().replace(/\r\n/g,'\n');
assert.equal(createHash('sha256').update(source).digest('hex'),'0c6ca47e6e9c41e39b31efaa0dda96293cbaf5f7a012b8d8d48d7cc2acc8c997');
const common='あしたのちゃいろいそら';
const script=[common,...(part==='A'?['すきなけしきをみにいこう','きょうのけっかを、いっしょにみてみましょう','みなさん、こんばんは','くりかえして、たしかめます']:['こっちにてをのばして','つぎのらうんどに、すすみましょう','さいごまできいてくださいね','おやすみって、いってほしい'])];
const times=[0,-1,1].map(i=>Number(center)+i*Number(stride));
assert(times.every(t=>Number.isInteger(t)&&t>=10&&t<=60)&&Number(stride)>0);
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
function render(line,T){
 const body=source.replace('}, T: 30, Tvc:', '}, T: '+T+', Tvc:').replace(/^var local = .*$/m,'var local = false;');
 assert(body.includes('}, T: '+T+', Tvc:')&&body.includes('var local = false;'));
 const buf=execFileSync(process.execPath,['-',line],{input:body,maxBuffer:4000000,timeout:15000});
 const k=buf.readUInt32LE(),offset=4+4*k;
 assert(k>0&&k%2===0&&(buf.length-offset)%960===0);
 const marks=Array.from({length:k},(_,i)=>buf.readUInt32LE(4+i*4));
 const pcm=new Int16Array(buf.buffer.slice(buf.byteOffset+offset,buf.byteOffset+buf.length));
 // 20 ms Hann, 10 ms hop. Measure normalized energy in 12 bands up to 10 kHz.
 const frames=[];
 for(let a=0;a+960<=pcm.length;a+=480){
  const bands=Array(12).fill(0);
  const x=Float64Array.from(pcm.subarray(a,a+960),(v,i)=>v*(.5-.5*Math.cos(2*Math.PI*i/959)));
  for(let j=2;j<=200;j++){
   const c=2*Math.cos(2*Math.PI*j/960);
   let p=0,q=0;
   for(let i=0;i<960;i++){const z=x[i]+c*p-q;q=p;p=z}
   bands[[400,600,800,1000,1300,1600,2000,2500,3200,4000,6000,10001].findIndex(f=>j*50<f)]+=Math.max(0,p*p+q*q-c*p*q);
  }
  const norm=Math.sqrt(bands.reduce((a,b)=>a+b,0));
  frames.push({v:bands.map(x=>Math.sqrt(x)/norm),norm});
 }
 return {marks,frames};
}
const cores=r=>r.marks.filter((_,i)=>i%2).map(i=>r.frames[i-1].v);
const ref=cores(render('あ、い、う、え、お',30));
const vowels=['あかさたなはまやらわゃがざだばぱ','いきしちにひみりぎじぢびぴ','うくすつぬふむゆるゅぐずづぶぷ','えけせてねへめれげぜでべぺ','おこそとのほもよろをごぞどぼぽょ'];
const result=script.map(line=>{
 const rows=times.map(t=>render(line,t)),base=rows[0];
 const kana=line.replaceAll('、','').match(/[ぁ-ん][ゃゅょ]?/gu);
 assert.equal(kana.length*2,base.marks.length,line);
 const peak=Math.max(...base.frames.map(f=>f.norm));
 const hot=base.frames.flatMap((f,i)=>i&&i+1<base.frames.length&&f.norm>peak*.1&&base.frames[i-1].norm>peak*.1&&base.frames[i+1].norm>peak*.1?[i]:[]);
 return rows.map(r=>{
  assert.deepEqual(r.marks,base.marks);
  const core=cores(r);
  const margin=kana.flatMap((k,i)=>{
   const j=vowels.findIndex(s=>s.includes(k.at(-1)));
   if(j<0||base.frames[r.marks[2*i+1]-1].norm<peak*.1)return [];
   const d=ref.map(v=>dist(v,core[i]));
   return [Math.min(...d.filter((_,idx)=>idx!==j))-d[j]];
  });
  // Vowel margin, frame curvature during active speech, spectral spread, upper-band retention.
  const bend=mean(hot.map(i=>Math.hypot(...r.frames[i].v.map((v,j)=>2*v-r.frames[i-1].v[j]-r.frames[i+1].v[j]))));
  const spread=mean(hot.map(i=>1/r.frames[i].v.reduce((s,v)=>s+v**4,0)));
  const upper=Math.sqrt(r.frames.reduce((s,f)=>s+f.norm**2*(f.v[10]**2+f.v[11]**2),0));
  return [mean(margin),bend,spread,upper/peak].map(x=>{assert(Number.isFinite(x));return +x.toFixed(5)});
 });
});
console.log(JSON.stringify({part,pin,times,result}));
