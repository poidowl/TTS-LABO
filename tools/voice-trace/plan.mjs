import {inspectDm} from "./dm02.mjs";
import {inspectFs} from "./fs01.mjs";

// Artificial acoustic states only. They exercise the real two encoders, not a
// substitute DM02 packer. They are neither speech recordings nor trained laws.
function state(hz, con=.04, unvoiced=false) {
  const row=Array(141).fill(0);
  for (let k=0;k<=128;k++) {
    const f=k*93.75;
    row[k]=unvoiced ? -30+22*Math.exp(-(((f-9000)/1900)**2))
      : -11*Math.log2(1+f/300) + 6*Math.cos(f/530);
  }
  row.splice(129,5,...(unvoiced ? [1,1,1,1,1] : [.06,.16,.3,.73,.96]));
  row.splice(134,7,646,1432,2800,0,con,unvoiced ? .94 : .45,unvoiced ? -34 : -28);
  return {hz,row};
}
export function examples() {
  const gap=Array(5).fill(null);
  const run=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
  const sweep=run(36,i=>state(255+i*.73));
  const attack=[...run(6,()=>state(285,.94,true)),...run(19,i=>state(419-2*i))];
  const release=run(20,i=>state(280,[.94,.94,.94,.91,.68,.47,.25,.07][i]??.04));
  return [
    {label:"人工・母音の上昇",frames:[...gap,...sweep,...gap]},
    {label:"人工・高い声の入り",frames:[...gap,...attack,...gap]},
    {label:"人工・一度の開き",frames:[...gap,...release,...gap]}
  ];
}

function changed(a,b) {
  if (a.length!==b.length) throw Error("符号長が変化");
  let count=0;
  for(let i=0;i<a.length;++i) if(a[i]!==b[i]) ++count;
  return count;
}
function perturb(frames,edit) {
  return frames.map(f=>{
    if(f===null) return null;
    const row=Array.from(f.row);
    edit(row);
    return {hz:f.hz,row};
  });
}

// Keep times and ordinal positions only. Request text and kana stay local.
// A voiced leading consonant can be entirely normal, e.g. /m/ or /z/.
export function locate(marks,rows,report) {
  return marks.map(({start,cEnd,end},i)=>{
    const consonant=rows.slice(start,cEnd);
    const firstUnvoiced=consonant.findIndex(r=>!r.f0);
    const inMora=e=>e.ms>=start*10 && e.ms<end*10;
    return {
      mora:i+1,ms:start*10,nucleusMs:cEnd*10,endMs:end*10,
      leadingVoicedMs:10*(firstUnvoiced<0 ? consonant.length : firstUnvoiced),
      folds:report.folds.filter(inMora).length,
      releaseRows:report.releases.filter(inMora).length,
      repeatStarts:report.repeats.filter(inMora).length
    };
  });
}

export async function inspectPlan(api,frames,options={}) {
  if (!Array.isArray(frames) || !frames.length || frames.length>3000 ||
      frames.some(x=>x!==null && (!Number.isFinite(x?.hz)||x.hz<70||x.hz>850||
        !Array.isArray(x.row)||x.row.length!==141||!x.row.every(Number.isFinite))))
    throw Error("1〜3000 行の発声計画が必要です。各行は null または {hz, row: 数値141個}");
  // Both encoders consume the same, already planned rows. Never re-plan for B.
  const dm=api.score.encode8(frames);
  const fs=Buffer.from(api.desk.encode132(frames));
  const d=await inspectDm(api,dm.bytes,options.announcer);
  const s=inspectFs(api,fs,options.detail);
  const {DM02_F0_MIN:lo,DM02_F0_MAX:hi}=api.codec;
  const boundedHz=[];
  frames.forEach((f,i)=>{
    if (f && d.rows[i].f0>0 && (f.hz<lo || f.hz>hi))
      boundedHz.push({ms:10*i,hz:f.hz,encoded:d.rows[i].f0});
  });
  // Trace a change in spectral shape and an independent positive control
  // through both packers. The original plan is never modified.
  const bright=perturb(frames,row=>{for(let j=91;j<=124;++j)row[j]+=6;});
  const first=perturb(frames,row=>{row[134]+=120;});
  const altDm=api.score.encode8(bright).bytes;
  const altFs=Buffer.from(api.desk.encode132(bright));
  const f1Dm=api.score.encode8(first).bytes;
  const render=bytes=>api.codec.decodeDm02(bytes,{seed:20260419,announcer:options.announcer??true});
  const plan={
    boundedHz,
    highBandDeltaBytes:{dm02:changed(dm.bytes,altDm),fs01:changed(fs,altFs)},
    firstFormantControlBytes:changed(dm.bytes,f1Dm),
    firstFormantControlSamples:changed(d.out,render(f1Dm)),
    highBandDeltaSamples:{
      dm02:changed(d.out,render(altDm)),
      fs01:changed(s.out,api.render(altFs))
    }
  };
  if (options.marks) plan.moras=locate(options.marks,d.rows,d.report);
  return {plan,dm02:d.report,fs01:s.report};
}
