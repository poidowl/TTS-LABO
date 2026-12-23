// Observe a trusted Genesis renderer in memory. Do not change the packer,
// user input or checkout. Verify the observed PCM against the untouched API.
import {strict as assert} from "node:assert";
const raw = x => Buffer.from(x.buffer,x.byteOffset,x.byteLength);
const traceCache = new WeakMap();

export function powerDb(power) {
  return power > 0 ? 10*Math.log10(power) : null;
}
export function power(wave) {
  let sum = 0;
  for (const x of wave) sum += x*x;
  return sum / wave.length;
}
export function difference(x,y) {
  assert.equal(x.length,y.length);
  let sq=0, changed=0;
  for (let i=0;i<x.length;++i) {
    if (!Number.isFinite(x[i]) || !Number.isFinite(y[i])) throw Error("PCM に非有限値があります");
    sq += (y[i]-x[i])**2;
    if (x[i] !== y[i]) ++changed;
  }
  const ref = power(x);
  return {changed,relativeDb:ref>0 ? powerDb(sq/x.length/ref) : null};
}

async function observer(api) {
  if (traceCache.has(api)) return traceCache.get(api);
  const src=api.dmSource;
  const start=src.indexOf("function renderDm02(buf, options, separate) {");
  const end=src.indexOf("  // Pass 2: Exact Analytical Parseval",start);
  if (start<0 || end<0) throw Error("未対応の DM02 描画器。既知版で再検査してください。");
  const sites=[];
  const body=src.slice(start,end).replace(
    /fF0\[(i|idx)\] = clampDemonBodyF0\(([^;\n]+)\);/g,
    (_,index,value) => {
      const stage = value.includes("flatPitchAmt") ? "rescue" :
        value.includes("df0") ? "lift" : value.includes("dSt") ? "edge" :
        index==="idx" && value.includes("2.5") ? "tail" : null;
      if (!stage) throw Error("DM02 の未知の基音処理を検出");
      sites.push(stage);
      return 'fF0['+index+'] = observeF0("'+stage+'",'+index+','+value+');';
    });
  if (!["rescue,lift,tail,edge","lift,tail,edge"].includes(sites.join(",")))
    throw Error("DM02 の計測点が変わっています。未検査をゼロ扱いしません。");
  const shim = `
    function observeF0(stage, frame, requested) {
      const actual = clampDemonBodyF0(requested);
      const bounded = clamp(requested,DM02_F0_MIN,DM02_F0_MAX);
      if (actual !== bounded) options.trace.folds.push({stage,frame,ms:frame*10,requested,actual,bounded});
      return options.boundOnly ? bounded : actual;
    }
    options.trace.fF0 = fF0;
  `;
  const boundary="const rBurst = v0 ? releaseBurst[i] : 0.0;";
  const tail=src.slice(end);
  if (tail.split(boundary).length!==2) throw Error("DM02 の開放音の計測点が不一致");
  const tapped=tail.replace(boundary,boundary+`
    if (rBurst > 0.05) options.trace.releases.push({
      frame:i, ms:i*10, strength:rBurst, nasal:Boolean(releaseIsAlvNas[i]),
      before:conArr[i-1], after:conArr[i]
    });`);
  const modified=src.slice(0,start)+body+shim+tapped;
  const module=await import("data:text/javascript;base64,"+Buffer.from(modified).toString("base64"));
  const result={module,sites};
  traceCache.set(api,result);
  return result;
}

export async function inspectDm(api,bytes,announcer=true) {
  if (bytes.length<24 || bytes.toString("latin1",0,4)!=="DM02" || bytes.readUInt32LE(12)>3000)
    throw Error("DM02 は 1〜3000 フレームの入力が必要です");
  const rows=api.score.inspectScore(bytes);
  const {module,sites}=await observer(api);
  const trace={folds:[],releases:[]};
  const options={seed:20260419,announcer};
  const {out,stems,clipSamples,preClipPeak}=module.separateDm02(bytes,{...options,trace});
  const plain=api.codec.decodeDm02(bytes,options);
  if (!raw(out).equals(raw(plain))) throw Error("計測用と元の DM02 出力が不一致");
  const names=api.score.STEMS;
  assert.equal(names.length,7);
  const tracks=names.map(n=>stems[n]);
  let maxAddError=0;
  for (let i=0;i<out.length;i++) {
    let sum=0;
    for (const track of tracks) sum+=track[i];
    maxAddError=Math.max(maxAddError,Math.abs(sum-out[i]));
  }
  const runs=[];
  for (const event of trace.releases) {
    if (event.nasal) continue;
    const last=runs.at(-1);
    if (last && event.frame===last.end+1 && event.after<event.before) last.end=event.frame;
    else runs.push({begin:event.frame,end:event.frame});
  }
  const repeats=runs.filter(x=>x.end>x.begin).map(x=>({
    ms:x.begin*10, count:x.end-x.begin+1
  }));
  let bounded=null;
  if (trace.folds.length) {
    const control={folds:[],releases:[]};
    const compare=module.decodeDm02(bytes,{...options,trace:control,boundOnly:true});
    bounded=difference(out,compare);
    for (const f of trace.folds) {
      f.finalHz=trace.fF0[f.frame];
      f.controlHz=control.fF0[f.frame];
    }
  }
  const report={
    frames:rows.length,announcer:announcer&&api.dmSource.includes("options.announcer === true"),
    foldSites:sites,folds:trace.folds,bounded, releases:trace.releases,repeats,
    clipSamples,preClipPeak,maxAddError,
    additive:clipSamples===0 && maxAddError<1e-6,
    stemDbfs:Object.fromEntries(names.map(k=>[k,powerDb(power(stems[k]))])),
  };
  return {report,out,rows};
}
