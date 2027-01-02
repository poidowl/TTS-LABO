// Reproduction with fully synthetic signals. node crossed.mjs
import {encodeWavToKoe,renderKoeToWav} from '../../koe/src/koe_codec.mjs';
import {voice,letters,sr,PULSES} from './fixture.mjs';
import {exactRows,relations,moveSource} from './source.mjs';

const features=['pitch','shape','phase','triples','withoutH1'];
const mean=arr=>arr.reduce((a,b)=>a+b,0)/arr.length;
const avg=xs=>Array.from(xs[0],(_,i)=>mean(xs.map(x=>x[i])));
const dist=(x,y)=>x.reduce((s,v,i)=>s+(v-y[i])**2,0);

function featuresOf(b) {
  const rows=exactRows(b).frames.slice(9,22).filter(r=>r.f0>0);
  if(!rows.length)return null;
  const cep=avg(rows.map(r=>r.voicedDb)),m=mean(cep);
  return {
    pitch:[mean(rows.map(r=>r.f0))],
    shape:cep.map(x=>x-m),
    phase:avg(rows.map(r=>Array.from(r.lowPhase).flatMap(x=>[Math.cos(x),Math.sin(x)]))),
    triples:avg(rows.map(r=>relations(r.lowPhase))),
    withoutH1:avg(rows.map(r=>relations(r.lowPhase,2)))
  };
}
function make(bank,opts) {
  const result=[];
  for(const pulse of PULSES.keys()) for (const v of letters) {
    for(const scale of bank.lengths) for (const hz of bank.pitches){
      const x=voice({v,pulse,hz,scale,...opts});
      const bytes=encodeWavToKoe(x,sr);
      result.push({v,pulse,scale,hz,bytes,data:featuresOf(bytes)});
    }
  }
  return result;
}

// The estimator never sees the nuisance label at prediction. The stress
// tests additionally omit one entire nuisance group from the reference set.
function predictor(pool,only) {
  function lookup(field,label,labels) {
    const refs=labels.map(k=>avg(pool.filter(z=>z[label]===k).map(z=>z.data[field])));
    return x=>{
      if(!x)return null;
      const d=refs.map(a=>dist(a,x[field]));
      return labels[d.indexOf(Math.min(...d))];
    };
  }
  const sources={},vowels={};
  for (const field of features) {
    if(only!=='vowels')sources[field]=lookup(field,'pulse',[0,1,2]);
    if(only!=='sources')vowels[field]=lookup(field,'v',[...letters]);
  }
  return {sources,vowels};
}

function audit(pool,test){
  const full=predictor(pool);
  const rows=test.map(z=>({z,dec:full}));
  const results={n:test.length,unread:test.filter(z=>!z.data).length};
  for(const [name,what,other] of [['sources','pulse','v'],['vowels','v','pulse']]){
    const drop=new Map([...new Set(pool.map(z=>z[other]))].map(x=>
      [x,predictor(pool.filter(z=>z[other]!==x),name)]));
    const n=(field,omit)=>rows.filter(({z,dec})=>
      (omit?drop.get(z[other]):dec)[name][field](z.data)===z[what]).length;
    results[name]=Object.fromEntries(features.map(field=>[field,[n(field,false),n(field,true)]]));
  }
  results.joint=rows.filter(({z,dec})=>dec.sources.triples(z.data)===z.pulse &&
    dec.vowels.shape(z.data)===z.v).length;
  results.pitchAboveHalfOctave=test.filter(z=>!z.data||Math.abs(Math.log2(z.data.pitch[0]/z.hz))>.5).length;
  return results;
}
const train=make({pitches:[150,210,270,330],lengths:[1]});
const shifted=make({pitches:[172,246,305,422],lengths:[.91,1,1.12]},{phase:.2});
const stress=make({pitches:[138,220,371,475],lengths:[.96,1.07]},
  {tilt:.45,width:1.15,skew:.052,phase:.692});
console.log('Each pair = all references, then leave out this entire vowel or pulse family');
console.log('shifted',JSON.stringify(audit(train,shifted)));
console.log('stress',JSON.stringify(audit(train,stress)));

// Full transport through unmodified KOE1 -> PCM -> KOE1. The control
// takes the very same middle pulse and changes only the assigned label.
const targets=shifted.filter(x=>x.pulse===1).flatMap(z=>[0,2].map(to=>({...z,pulse:to})));
for(const [id,options] of [
  ['identity',{mix:0}],['level only, stored phase fixed',{phase:false,compensate:0}],
  ['requested phase only',{level:false}],['both, reverse correction',{compensate:-1}],
  ['both, no correction',{compensate:0}],['both, compensate',{compensate:1}]
]) {
  const played=targets.map(z=>{
    const b=moveSource(z.bytes,{...options,to:z.pulse});
    const out=renderKoeToWav(b);
    const data=featuresOf(encodeWavToKoe(out.pcm,out.sr));
    return {...z,data};
  });
  const r=audit(train,played);
  console.log(id, JSON.stringify({n:r.n,unread:r.unread,source:r.sources.triples[0],
    vowel:r.vowels.shape[0],joint:r.joint,pitchAboveHalfOctave:r.pitchAboveHalfOctave}));
}
