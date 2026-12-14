import {fftRadix2} from '../concepts/koe/src/koe_codec.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {synthSolo02} from '../src/engines/solo02.mjs';
import {CRYSTAL_PRESETS, renderKoe1Crystal48k as render} from '../neon/solo02_kawaii/crystal_koe1_renderer.mjs';

const ref = synthSolo02('おはよう、いいあさだね。').koe;
function fixture(voiced, air) {
  const k = ref.slice();
  k.fill(0,16);
  for (let i=16;i<k.length;i+=52) {
    if (voiced) {
      k[i+1]=32; // 256 Hz
      k.fill(80,i+4,i+32);
      for(let b=0;b<28;b++) k[i+4+b]=80+Math.round(60*Math.exp(-0.5*((b-22)/1.5)**2));
    }
    if (air) k.fill(104,i+40,i+52);
  }
  return k;
}
test('KOE1 rests stay silent under normalization in every Summit preset',()=>{
  const k=fixture(false,false);
  const emptyVoice=fixture(false,false);
  for(let i=16;i<emptyVoice.length;i+=52) emptyVoice[i+1]=32;
  assert.ok(render(emptyVoice).samples.every(x=>x===0));
  for(const p of Object.keys(CRYSTAL_PRESETS)) {
    const {samples:y}=render(k,p);
    assert.equal(y.length,(k.length-16)/52*480);
    assert.ok(y.every(x=>x===0),p);
  }
});
test('unvoiced frication survives and does not inherit vowel warp',()=>{
  const k=fixture(false,true);
  const a=render(k,{formantScale:1}).samples;
  assert.ok(a.some(x=>Math.abs(x)>0.01));
  assert.deepEqual(a,render(k,{formantScale:1.1}).samples);
});
test('voiced air follows the tract even when the harmonic part is isolated out',()=>{
  // Subtract peak-independent harmonic projection before comparing residuals.
  const air=fixture(true,true), dry=fixture(true,false);
  function residual(scale) {
    const opts={formantScale:scale};
    const y=render(air,opts).samples,h=render(dry,opts).samples;
    const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
    const gain=dot(y,h)/dot(h,h);
    const v=y.map((x,i)=>x-gain*h[i]);
    const norm=Math.sqrt(dot(v,v));
    return v.map(x=>x/norm);
  }
  const a=residual(1),b=residual(1.12);
  assert.ok(a.reduce((s,x,i)=>s+x*b[i],0)<0.999);
});
test('direct speech keeps the frame clock, finite headroom and deterministic replay',()=>{
  for(const p of ['otona_midnight','astra_summit_v2']) {
    const y=render(ref,p).samples;
    assert.equal(y.length,(ref.length-16)/52*480);
    assert.ok(y.every(x=>Math.abs(x)<=0.88001));
    assert.ok(y.some(x=>Math.abs(x)>0.1));
    assert.deepEqual(y,render(ref,p).samples);
    assert.ok(y.slice(0,4800).every(x=>x===0));
  }
});

// These three readings are the controls in KOMORU_SPECIMEN.md.
// Compare to the published preset at rate 1.0, not a universal voice cutoff.
// Integrate exact DFT bins via a zero-padded radix-2 transform.
function shares(y) {
  const n=2**Math.ceil(Math.log2(y.length));
  const re=new Float64Array(n), im=new Float64Array(n);
  re.set(y);
  fftRadix2(re,im,false);
  let total=0, pres=0, high=0;
  for(let i=0;i<=n/2;i++){
    const p=re[i]**2+im[i]**2, f=i*48000/n;
    total+=p;
    if(f>=2000 && f<4200)pres+=p;
    if(f>=4200 && f<10000)high+=p;
  }
  return [100*pres/total,100*high/total];
}
test('preserve presence and high-band energy on paired controls',()=>{
  for(const [text,midnight,bright] of [
    ['まだかな、もういいよ。',[2.967,0.606],[4.895,1.370]],
    ['おはよう、いいあさだね。',[1.057,0.492],[5.715,1.038]],
    ['ねえねえ、きょおの、はいしん、たのしみだね。',[1.137,0.612],[4.102,1.267]],
  ]){
    const k=synthSolo02(text).koe;
    for(const [p,base] of [['otona_midnight',midnight],['asagaeri_miku',bright]]){
      const bands=shares(render(k,p).samples);
      // Engineering tripwire: flag >1 dB loss in either band for review.
      assert.ok(bands.every((x,i)=>x>=base[i]*10**(-0.1)),p+' '+text+' '+bands);
    }
  }
});
