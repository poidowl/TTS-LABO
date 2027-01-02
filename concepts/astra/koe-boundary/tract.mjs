// Source vs tract / 発振と共鳴を独立に動かす
// Node 22+, Astra. Run from repo root: node concepts/astra/koe-boundary/tract.mjs [new-directory]
// Standalone synthetic experiment. Karui LF-like pulse, resonators and vowel targets
// adapted from src/engines/karui.mjs @ fa03a70. 24 kHz, stock KOE1 (10 ms).
// No breath, jitter, consonants or gain automation. Every condition starts in /a/.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {encodeWavToKoe,parseKoeBytes} from '../../koe/src/koe_codec.mjs';
const VOWELS = {
  a: [810, 1430, 2900, 3950, 115, 165, 240, 340],
  i: [340, 2500, 3350, 4200, 95,  175, 250, 340],
  u: [390, 1380, 2680, 3850, 105, 165, 235, 330],
  e: [540, 2140, 3020, 4050, 105, 165, 240, 340],
  o: [560, 1040, 2750, 3900, 110, 160, 240, 330],
  N: [350, 1260, 2550, 3750, 145, 220, 270, 350],
}
function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}
function makeResonator() {
  return { y1: 0, y2: 0, a1: 0, a2: 0, g: 1 };
}
function setResonator(r, freq, bw, sr) {
  const f = clamp(freq, 80, sr * 0.44);
  const b = clamp(bw, 35, 1400);
  const rad = Math.exp(-Math.PI * b / sr);
  const cosw = Math.cos((2 * Math.PI * f) / sr);
  r.a1 = 2 * rad * cosw;
  r.a2 = -rad * rad;
  r.g = 1 - r.a1 - r.a2;
}
function stepResonator(r, x) {
  const y = r.g * x + r.a1 * r.y1 + r.a2 * r.y2;
  r.y2 = r.y1;
  r.y1 = y;
  return y;
}
function lfPulse(p, te = 0.56, ta = 0.055) {
  if (p < te) {
    const u = p / te;
    // 0 -> 正の山 -> te で -1.0 へ落ち込む滑らか曲線
    const wave = Math.sin(Math.PI * u) * Math.exp(1.35 * (u - 0.72)) - 1.0 * Math.pow(u, 6);
    return wave;
  }
  const d = (p - te) / ta;
  return -Math.exp(-d) * (1 - (p - te) / (1 - te + 1e-6));
}
// Closed-set vowel test only. Targets are from the same tract model.
// A pitch jump is a change in the encoded estimate, not proof that
// the driving oscillator moved. No inference about perceived quality.
const sr=24000, hop=240, vowels='aiueo';
function synth(labels,hz){
  const r=Array.from({length:4},makeResonator);
  const f=VOWELS.a.slice(), x=new Float32Array(labels.length*hop);
  let phase=0;
  for(let n=0;n<x.length;n++){
    const k=Math.floor(n/hop);
    if(n%24===0){
      const target=VOWELS[labels[k]];
      for(let j=0;j<8;j++) f[j]+=.12*(target[j]-f[j]);
      for(let j=0;j<4;j++) setResonator(r[j],f[j],f[j+4],sr);
    }
    phase=(phase+hz(n/sr)/sr)%1;
    let y=lfPulse(phase,.56,.072);
    for(const filter of r)y=stepResonator(filter,y);
    x[n]=y;
  }
  return x;
}
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
function encode(x){
  const peak=x.reduce((m,y)=>Math.max(m,Math.abs(y)),0);
  assert(peak<20);
  const bytes=encodeWavToKoe(x.map(y=>.05*y),sr);
  const {frames,hop:h}=parseKoeBytes(bytes);
  assert.equal(h,hop);
  return {bytes,frames};
}
// Ignore gain. No access to F0, phase, source samples or time in this classifier.
function shape(frame){
  const v=Array.from(frame.voicedDb), m=mean(v);
  return v.map(x=>x-m);
}
const prototypes=[];
for(const v of vowels)for(const hz of [150,210,270,330]){
  const rows=encode(synth(v.repeat(36),()=>hz)).frames.slice(16,32).map(shape);
  prototypes.push([v,rows[0].map((_,i)=>mean(rows.map(a=>a[i])))]);
}
function decode(frames){
  const raw=frames.map(fr=>{
    const x=shape(fr);
    let best=Infinity,label='a';
    for(const [v,p] of prototypes){
      const d=p.reduce((s,y,i)=>s+(y-x[i])**2,0);
      if(d<best){best=d;label=v;}
    }
    return label;
  });
  return raw.map((v,i)=>raw[i-1]===raw[i+1] && raw[i-1]?raw[i-1]:v).join('');
}
const stretch=s=>[...s].map(v=>v.repeat(22)).join('');
const score=(a,b)=>mean([...a].map((v,i)=>Number(v===b[i])));
const out=process.argv[2];
if(out)fs.mkdirSync(out);
function save(name,x){
  if(!out)return;
  const b=Buffer.alloc(44+2*x.length);
  b.write('RIFF'); b.writeUInt32LE(b.length-8,4); b.write('WAVEfmt ',8);
  for(const [p,v] of [[16,16],[24,sr],[28,sr*2],[40,x.length*2]])b.writeUInt32LE(v,p);
  for(const [p,v] of [[20,1],[22,1],[32,2],[34,16]])b.writeUInt16LE(v,p);
  b.write('data',36);
  const peak=x.reduce((m,y)=>Math.max(m,Math.abs(y)),0);
  x.forEach((y,i)=>b.writeInt16LE(Math.round(.8*32767*y/peak),44+i*2));
  fs.writeFileSync(out+'/'+name+'.wav',b,{flag:'wx'});
}
for(const hz of [180,240,305]){
  const fixed=()=>hz, moving=t=>hz*(1+.09*Math.sin(2*Math.PI*1.7*t));
  const a=stretch('aaaaaaaa'), seq=stretch('aiueoaei');
  let base;
  for(const [name,labels,source] of [['fixed',a,fixed],['source',a,moving],['tract',seq,fixed],['both',seq,moving]]){
    const x=synth(labels,source),{bytes,frames}=encode(x);
    base??=bytes;
    const predicted=decode(frames);
    // Changed bytes are not evidence of independent physical variables.
    const changes=[[0,2],[2,3],[3,4],[4,32],[32,40],[40,52]].map(([lo,hi])=>
      frames.slice(5,-4).filter((_,j)=>{
        const k=16+(j+5)*52;
        return bytes.slice(k+lo,k+hi).some((v,i)=>v!==base[k+lo+i]);
      }).length);
    const jumps=[];
    for(let i=5;i<frames.length-4;i++){
      const u=frames[i-1].f0,v=frames[i].f0;
      if(u&&v&&Math.abs(v-u)>=2)jumps.push(i);
    }
    const centers=Array.from({length:8},(_,i)=>predicted[22*i+11]).join('');
    console.log(hz,name,'changed rows (F0,attack,shimmer,ERB,phase,air)',changes,
      'jumps',jumps.length,'near transition (±30ms)',jumps.filter(i=>Math.abs(i-22*Math.round(i/22))<=3).length,
      'decoded',centers,'match',score(labels,predicted).toFixed(3),'unvoiced',frames.filter(r=>!r.f0).length);
    if(hz===305){
      save(name,x);
      if(name==='both')save('revoice',synth(predicted,()=>180));
    }
  }
}

// Held-out vowel order and durations, each directed pair is tested.
// Every directed pair of different Japanese vowels. No timing input to decode().
for(const hz of [180,240,305]){

  const pairs=[];
  for(const v of vowels)for(const w of vowels)if(v!==w)pairs.push(v+w);
  let labels='',centers=[],edges=[];
  for(const [j,pair] of pairs.entries()){
    for(const v of pair){
      const duration=12+((j*7+labels.length*3)%19);
      if(labels.length&&labels.at(-1)!==v)edges.push(labels.length);
      centers.push(labels.length+Math.floor(duration/2));
      labels+=v.repeat(duration);
    }
  }
  for(const moving of [false,true]){
    const {frames}=encode(synth(labels,t=>hz*(moving?1+.09*Math.sin(2*Math.PI*1.7*t):1)));
    const pred=decode(frames);
    const hits=centers.filter(i=>pred[i]===labels[i]).length;
    const jumps=frames.flatMap((f,i)=>i>4 && i<frames.length-4 && f.f0 && frames[i-1].f0 && Math.abs(f.f0-frames[i-1].f0)>=2?[i]:[]);
    console.log('pairs',hz,moving,'centers',hits,centers.length,'rows',score(labels,pred).toFixed(3),'jumps',jumps.length,'near',jumps.filter(i=>edges.some(e=>Math.abs(e-i)<=3)).length);
  }
}
