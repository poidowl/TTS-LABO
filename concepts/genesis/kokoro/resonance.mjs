// From f481146. The language supplies gestures, never a Japanese
// transcription. A common spectral residual gets one vote per vowel.
import {reference} from "../shared/demo-model.mjs";
import {vesselDb} from "./vowel-expression.mjs";
import {project} from "../shared/profile.mjs";

const vector=(n,f)=>Array.from({length:n},(_,i)=>f(i));
const median=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)];
const basis=vector(14,k=>vector(129,j=>Math.cos(Math.PI*(j+.5)*(k+7)/129)));
const vowels=new Set("AA AE AH AO AW AY EH ER EY IH IY OW OY UH UW".split(" "));

export function resonance(model) {
  const response=model.vesselResidual && vesselDb(model.vesselResidual);
  const anchors=Array.from("aiueo",v=>{
    const ref=reference("ja",v)[3], rows=model.A.targets[v];
    if(!rows) return null;
    const diff=vector(129,j=>median([2,3,4].map(i=>rows[i][j]))-ref[j]);
    return {centre:ref.slice(134,136), db:response instanceof Float64Array?response:response?.[v],
      modes:basis.map(m=>2/129*m.reduce((s,x,j)=>s+x*diff[j],0))};
  });
  if(anchors.includes(null)) return null; // Keep the existing projection for partial inventories.
  // Remove gain and leave modes 1..6 to the station. Never transfer
  // a single vowel's spectrum. Limit the added common curve as a whole.
  const modes=basis.map((_,i)=>median(anchors.map(a=>a.modes[i])));
  const curve=vector(129,j=>basis.reduce((s,m,k)=>s+m[j]*modes[k],0));
  const scale=Math.min(1,4/Math.max(...curve.map(Math.abs)));
  return {anchors:anchors.map(({centre,db})=>({centre,db})),detail:curve.map(x=>x*scale)};
}

export function applyResonance(score,profile,voice) {
  const frames=project(score.frames,profile);
  // The German planner uses the same vowel event IDs as English,
  // with its own IPA and moving formant coordinates.
  for(const {phone,lo,hi} of score.events) {
    if(!vowels.has(phone)) continue;
    for(let i=lo+2;i<hi-2;i++) {
      const f=frames[i];
      if(!f || f.row[129]>=.9999) continue;
      const row=f.row;
      const weights=voice.anchors.map(({centre:[x,y]})=>
        1/(1+((row[134]-x)/180)**2+((row[135]-y)/420)**2)**2);
      const sum=weights.reduce((a,b)=>a+b);
      const fade=Math.min(1,(i-lo-1)/2,(hi-2-i)/2);
      for(let j=0;j<129;j++) {
        const vessel=voice.anchors.reduce((s,a,k)=>s+weights[k]*(a.db?.[j]??0),0)/sum;
        row[j]+=fade*(vessel+voice.detail[j]);
      }
    }
  }
  return frames;
}
