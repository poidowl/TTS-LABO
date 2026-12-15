import assert from 'node:assert/strict';
import {propose} from './contour.mjs';
import {encodeWavToKoe as original} from './concepts/koe/src/original.mjs';
import {encodeWavToKoe as encode, parseKoeBytes as parse} from './concepts/koe/src/koe_codec.mjs';
const sr=24000, tau=2*Math.PI, hz = z => parse(z).frames.map(row=>row.f0);
const err = (f,ref) => Math.abs(1200*Math.log2(f/ref));
const legacy=[], corrected=[];
for(let f=89; f<=649; f+=3.75){
  const x=Float32Array.from({length:sr/10},(_,i)=>{
    const t=tau*i*f/sr;
    return .25*Math.cos(t)+.15*Math.sin(2*t+.1)+.06*Math.cos(5*t+.3);
  });
  const base=encode(x,sr);
  assert.deepEqual(base,original(x,sr));
  const a=hz(base), b=hz(encode(x,sr,{fixedVertex:true}));
  for(let k=2;k<8;k++){
    legacy.push(err(a[k],f));
    corrected.push(err(b[k],f));
  }
}
function summary(v) {
  v.sort((a,b)=>a-b);
  return [v.length,(v[v.length/2-1]+v[v.length/2])/2,v.at(-1)];
}
console.log('steady [n, median, max] cents',summary(legacy),summary(corrected));
assert(Math.max(...corrected)<1 && Math.max(...legacy)>6);

// A short interfering tone is a useful counterexample to simple smoothing.
// With zero detuning the waveform has a genuine lower repetition frequency.
for (const f of [240,385,568]) {
  for(const kind of ['detuned','locked','step','silence']) {
    const x=Float32Array.from({length:sr*.18},(_,i)=>{
      const t=tau*i*f/sr;
      const a=.32*Math.cos(t)+.15*Math.cos(2*t+.2)+.085*Math.cos(3*t+.7);
      if (i<sr*.07 || i>=sr*.11) return a;
      if (kind==='step') return .3*Math.cos(t/2)+.14*Math.cos(t);
      if (kind==='silence') return 0;
      return a+.16*Math.cos(2.5*t+(kind==='detuned'?tau*25*i/sr:0));
    });
    const a=original(x,sr), logs=[];
    const out=encode(x,sr,{contour(...args) {
      const result=propose(...args);
      logs.push(...result.changes);
      return result;
    }});
    const before=hz(a)[9], after=hz(out)[9];
    console.log(kind, f, before, after, logs.length);
    if(kind==='detuned') {
      assert(err(before,f)>900 && err(after,f)<60);
      assert(logs.length>=2);
    } else {
      if (kind==='locked'||kind==='step') assert(err(before,f/2)<60);
      assert.equal(logs.length,0);
      assert.deepEqual(a,out);
    }
  }
}

// A divided-by-three seed is a tracker-independent control. Check also that
// an unvoiced hole is never filled or bridged by the proposal step.
for(const hop of [120,240]){
  const x=Float32Array.from({length:sr/5},(_,i)=>.3*Math.cos(tau*i*420/sr));
  const track=new Float64Array(x.length/hop).fill(420);
  track.fill(140,6,9);
  const changes=propose(x,sr,hop,track).changes;
  assert.deepEqual(changes.map(p=>p.multiple),[3,3,3]);
  track[7]=0;
  assert.deepEqual(propose(x,sr,hop,track).changes,[]);
}
