// Used by air-run.sh in a temporary source tree. All probes are offline.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseKoeBytes as parse,encodeWavToKoe as encode} from './concepts/koe/src/koe_codec.mjs';
import {renderKoe1Crystal48k as play} from './neon/solo02_kawaii/crystal_koe1_renderer.mjs';
import {renderKoe1Crystal48k as stock} from './neon/solo02_kawaii/original.mjs';
import {renderBinAir} from './concepts/astra/koe-boundary/bin-air.mjs';
import {encodeTwoClocks} from './multirate.mjs';
import {encodeRiffWav16,decodeRiffWav} from './wav_io.mjs';
const {INPUT,OUT}=process.env;
const common={centerRows:true,guardCarriers:true,followPitch:true,readLowPhase:true,
  walk:90,midBalanceDb:5.8,highBalanceDb:8};
const m2=y=>y.reduce((s,x)=>s+x*x,0)/y.length;
const save=(name,b)=>{if(OUT)writeFileSync(join(OUT,name),b,{flag:'wx'});};

function experiment(b,label) {
  const {sr,totalSamples,nFrames,hop,byteLength}=parse(b);
  assert.ok(sr===24000 && totalSamples>=960 && totalSamples<=sr*90 &&
    hop>=96 && hop<=480 && Math.ceil(totalSamples/hop)===nFrames &&
    byteLength===16+52*nFrames,'Expected a full 24 kHz score of 40 ms to 90 s, 4–20 ms rows');
  assert.deepEqual(play(b).samples,stock(b).samples);
  for(const plainCarrier of [false,true]) for(const binAir of [false,true]) {
    const code=label+'-'+(plainCarrier?'direct':'styled')+'-'+(binAir?'bins':'bank');
    const {samples:y}=play(b,{...common,plainCarrier,binAir});
    assert.ok(y.every(Number.isFinite));
    assert.equal(y.length,2*totalSamples);
    save(code+'.wav',encodeRiffWav16(y,48000));
    console.log(code, y.length,'samples at 48 kHz');
  }
}
function checkFields(a,b) {
  assert.equal(a.length,b.length);
  for(let j=0;j<a.length;j++)
    if(j<16 || (j-16)%52<40)assert.equal(a[j],b[j]);
}
function fixture() {
  const rate=24000, count=rate*2, hop=120, L=count/hop;
  let phase=0, seed=437;
  const pitches=Float64Array.from({length:L},(_,j)=>300+58*Math.sin(2*Math.PI*5*(j+.5)/200));
  const y=Float32Array.from({length:count},(_,j)=>{
    phase+=2*Math.PI*(300+58*Math.sin(2*Math.PI*5*j/rate))/rate;
    return .32*Math.sin(phase)+.14*Math.cos(3*phase)+.06*Math.cos(8*phase);
  });
  const w=y.map(()=>{seed=(1664525*seed+1013904223)>>>0;return .043*(seed/2147483648-1);});
  const calc=(x,flags)=>{
    const b=encode(x,rate,{hop,force:pitches,...flags});
    const z=renderBinAir(parse(b));
    return [b,m2(z.subarray(4800,z.length-4800))];
  };
  for(const mixed of [false,true]) {
    const x=mixed?y.map((v,i)=>v+w[i]):y;
    const [a,p]=calc(x,{}), [b,q]=calc(x,{calibrateAir:true});
    const [c,r]=calc(x,{calibrateAir:true,sweepAir:true});
    checkFields(a,b); checkFields(a,c);
    const base=m2((mixed?w:y).subarray(2400,count-2400));
    const arr=[p,q,r].map(v=>v/base);
    console.log(mixed?'added power ratios':'spurious power ratios',arr.map(v=>v.toPrecision(4)));
    if(mixed) assert.ok(Math.abs(arr[2]-1)<.2 && Math.abs(arr[2]-1)<Math.abs(arr[0]-1));
    else assert.ok(r<p/3);
  }
  return y.map((v,i)=>v+w[i]);
}
function run(x) {
  assert.ok(x.length>=960 && x.length<=90*24000 && x.every(Number.isFinite));
  const a=encodeTwoClocks(x,24000);
  const b=encodeTwoClocks(x,24000,{calibrateAir:true});
  checkFields(a,b);
  save('as-written.koe',a);save('calibrated.koe',b);
  experiment(a,'as-written'); experiment(b,'calibrated');
}
if(!INPUT)run(fixture());
else {
  const bytes=readFileSync(INPUT);
  if(bytes.subarray(0,4).toString()==='KOE1')experiment(bytes,'score');
  else {
    const {pcm,sr}=decodeRiffWav(bytes);
    assert.equal(sr,24000,'Use a 24 kHz PCM WAV');
    run(pcm);
  }
}
