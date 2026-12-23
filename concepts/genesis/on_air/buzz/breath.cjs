// Control experiment. No audio is saved. Set an independent upper target
// on the periodic swing of the residual gain in well-voiced interiors only.
'use strict';
const decode=require('../sparkless-connected.cjs');
const base=require('../sparkless.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const raw=y=>Buffer.from(y.buffer,y.byteOffset,y.byteLength);
const db=x=>10*Math.log10(Math.max(1e-25,x));
function trial(b){
 const original=base(b),candidate=decode(b,{interiorBreathSwingDb:2});
 const phase=decode(b,{connectHarmonics:true}),combined=decode(b,{connectHarmonics:true,interiorBreathSwingDb:2});
 const tone=base(b,{atomsOnly:true}),tone2=decode(b,{interiorBreathSwingDb:2,atomsOnly:true});
 assert(raw(tone).equals(raw(tone2)));assert(raw(original).equals(raw(decode(b,{interiorBreathSwingDb:100}))));
 const linked=j=>j>=0&&j<b.readUInt32LE(12)&&b[18+132*j]&&b.readUInt16LE(16+132*j);
 let samples=original.length,changed=0,centreChanges=0,outside=0,sum=0,a=0,c=0,peak=0,p0=0,p1=0;
 for(let i=0;i<samples;i++){
  const k=Math.floor((i-240)/480);
  if(!linked(k)||!linked(k+1)){
   assert.equal(candidate[i],original[i]);assert.equal(combined[i],phase[i]);outside++;
  }
  if(candidate[i]!==original[i]){changed++;if(i%480===240)centreChanges++;}
  const r=original[i]-tone[i],s=candidate[i]-tone[i];
  const err=Math.abs((candidate[i]-original[i])-(combined[i]-phase[i]));
  const threshold=(Math.abs(candidate[i])+Math.abs(original[i])+Math.abs(combined[i])+Math.abs(phase[i]))*2**-24;
  assert(err<threshold+2e-15);
  sum+=(candidate[i]-original[i])**2;a+=r*r;c+=s*s;p0+=original[i]**2;p1+=candidate[i]**2;
  peak=Math.max(peak,Math.abs(combined[i]));
 }
 return {samples,changed,centreChanges,outside,peak,residualLevelChangeDb:db(c/a),fullLevelChangeDb:db(p1/p0),differenceDb:db(sum/p0)};
}
module.exports=trial;
if(require.main===module) console.log(JSON.stringify(trial(fs.readFileSync(process.argv[2])),null,2));
