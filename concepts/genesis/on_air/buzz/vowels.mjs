// Synthetic test curves. These are formant examples, not a speaker model.
// Ground truth is the unquantized, continuously evaluated source/filter
// description. Only the time reconstruction and quantization are being tested.
import {truth} from './reference.mjs';
import {encode132} from './encoder.mjs';
import stock from '../sparkless.cjs';
import connect from '../sparkless-connected.cjs';
import {strict as assert} from 'node:assert';
const vowels={a:[790,1250,2800],i:[320,2480,3220],u:[375,1350,2570],e:[520,2120,2880],o:[530,935,2550]};
const widths=[135,185,255];
const list=Object.keys(vowels);
const TAU=Math.PI*2;
const db=x=>10*Math.log10(Math.max(x,1e-24));
function data(from,to,base,slope,n,shape,tilt) {
  // n measured in hops (0.01 s). The independent source phase is the analytic
  // integral of the prescribed F0 trajectory, never read from encoded phases.
  const m=(1+Math.tanh((n-12)/shape))/2;
  const formants=vowels[from].map((x,j)=>x+(vowels[to][j]-x)*m);
  const hz=base+slope*n;
  const row=Array(141).fill(0);
  for(let k=0;k<=128;k++){
    const f=k*93.75;
    let a=-tilt*Math.log2(1+f/320);
    for(let j=0;j<3;j++){
      const centre=formants[j];
      a-=10*Math.log10((1-(f/centre)**2)**2+(widths[j]*f/centre**2)**2);
    }
    row[k]=a;
  }
  row.splice(129,5,...[.045,.13,.32,.7,.95]);
  row[140]=-32+4*Math.sin(TAU*(n+3)/31)-3*Math.cos(TAU*(n+7)/23);
  const angle=TAU*.01*(base*n+slope*n*n/2);
  return {row,hz,angle};
}
function run(from,to,pitch,slope,shape,tilt) {
  const N=25;
  const sample=t=>data(from,to,pitch-12*slope,slope,t,shape,tilt);
  const bytes=Buffer.from(encode132(Array.from({length:N},(_,i)=>sample(i))));
  const single=Buffer.from(bytes);
  for(let i=0;i<N;i++)single.fill(0,16+132*i+4,16+132*i+96);
  const before=[bytes,single].map(x=>stock(x,{atomsOnly:true}));
  const after=[bytes,single].map(x=>connect(x,{atomsOnly:true,connectHarmonics:true}));
  const clean=[0,0],old=[0,0],now=[0,0];
  let samples=0;
  for(let n=240+480+12;n<(N-2)*480+240;n+=24){
    const real=truth(sample((n-240)/480));
    for(let j=0;j<2;j++) {
      clean[j]+=real[j]**2;
      old[j]+=(real[j]-before[j][n])**2;
      now[j]+=(real[j]-after[j][n])**2;
    }
    ++samples;
  }
  assert.equal(samples,440);
  return {from,to,pitch,slope,shape,tilt,samples,...Object.fromEntries(['body','first'].map((key,j)=>[key,{old:db(old[j]/clean[j]),now:db(now[j]/clean[j]),improvement:db(old[j]/now[j])}]))};
}
const cases=[];
for (let i=0;i<5;i++)for(let j=0;j<5;j++)
  for(const [pitch,slope,shape,tilt] of [[257,0,5,14],[274.6,.37,4,12],[305.4,-.89,2.5,16],[295.2,2.45,3,10],[281.1,-3.65,1.75,15],[266.2,.1,7,19]]){
    cases.push(run(list[i],list[j],pitch,slope,shape,tilt));
  }
console.log(JSON.stringify(cases));
