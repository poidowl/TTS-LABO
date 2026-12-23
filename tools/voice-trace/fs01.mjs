// All paths consume exactly the same FS01 bytes and use the same default seed.
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {difference,power,powerDb} from "./dm02.mjs";
const raw=x=>Buffer.from(x.buffer,x.byteOffset,x.byteLength);
const same=(x,y)=>raw(x).equals(raw(y));
function peaks(code) {
  if (code.length<148 || code.toString("latin1",0,4)!=="FS01" || code.readUInt32LE(4)!==48000)
    throw Error("48 kHz の FS01 が必要です");
  const n=code.readUInt32LE(12);
  if (!n || n>3000 || code.length!==16+n*132 || code.readUInt32LE(8)!==480*n)
    throw Error("FS01 は末尾まで揃った 1〜3000 フレームにしてください");
  const rows=[];
  for (let i=0;i<n;i++) {
    const j=16+i*132;
    const h1=code[j+2] && code.readUInt16LE(j)/4;
    rows.push(h1);
  }
  return rows;
}

function observe(api,code,rows,original) {
  // Only the trusted JS at the chosen git revision is executed. The score
  // is always data. Capture the atom actually selected, not a WAV estimate.
  const marker="if (d > 1e-4 && h1Atom) {";
  if (api.fsSource.split(marker).length!==2) throw Error("FS01 の同期処理が変わっています。未検査をゼロ扱いしません。");
  const stats=new Float64Array(3*rows.length);
  const result={};
  Function("module","values",api.fsSource.replace(marker,marker+
    " values[3*i]=d; values[3*i+1]=h1Atom.freqHz; values[3*i+2]=row.atoms.indexOf(h1Atom);"))(result,stats);
  if (!same(result.exports(code),original)) throw Error("FS01 の計測経路と通常版が不一致");
  let locked=0,strong=0;
  const other=[];
  for (let i=0;i<rows.length;i++) {
    if (stats[3*i]>0) {
      locked++;
      if (stats[3*i]>.57) strong++;
      if (stats[3*i+2]!==0) other.push({ms:10*i,atom:stats[3*i+2]+1,selectedHz:stats[3*i+1],firstHz:rows[i]});
    }
  }
  return {stats,locked,strong,other};
}

function detail(bytes, waves, stats) {
  const exe=fileURLToPath(new URL("sidebands.py",import.meta.url));
  const r=spawnSync("python3",["-B",exe],{
    input:Buffer.concat([bytes,...waves.map(raw),raw(stats)]),encoding:"utf8",maxBuffer:1<<20,
    env:{...process.env,OPENBLAS_NUM_THREADS:"1"}
  });
  if (r.status!==0) {
    if (r.error?.code==="ENOENT" || r.stderr?.includes("ModuleNotFoundError"))
      throw Error("--detail には Python 3 と NumPy が必要です");
    throw Error("倍音の独立検算に失敗しました。"+(r.stderr||"").trim().split("\n").at(-1));
  }
  return JSON.parse(r.stdout);
}

export function inspectFs(api,code,deep=false) {
  const first=peaks(code);
  const x=api.render(code); // stock, no sieve
  const tone=api.spark(code,{atomsOnly:true});
  const {stats,locked,strong,other}=observe(api,code,first,x);
  const desk=api.spark(code,{residualScale:1,glottalDepth:0,plosiveGuard:false});
  const noLock=api.spark(code,{glottalDepth:0});
  const report={
    frames:first.length, h1Frames:first.filter(Boolean).length,locked,strong,other,
    desk:difference(x,desk),noLock:difference(x,noLock),
    connected:null,breath:null,detail:null,
  };
  if (api.hasConnected) {
    const run=api.connected;
    if (!same(x,run(code))) throw Error("連結を無効にしても通常版と一致しません");
    const a=api.renderConnected(code);
    const ta=run(code,{atomsOnly:true,connectHarmonics:true});
    const b=run(code,{interiorBreathSwingDb:2});
    if (!same(tone,run(code,{atomsOnly:true,interiorBreathSwingDb:2})))
      throw Error("息のみの設定が周期音まで変更しました");
    let outside=0,outsideChanged=0,centresChanged=0,breathOutsideChanged=0;
    let residualRoundFailures=0,residualDelta=0;
    for (let i=0;i<x.length;i++) {
      const j=Math.floor((i-240)/480);
      if (!first[j] || !first[j+1]) {
        outside++;
        if (x[i]!==a[i]) outsideChanged++;
        if (x[i]!==b[i]) breathOutsideChanged++;
      }
      if (i%480===240 && x[i]!==a[i]) centresChanged++;
      const noise=(a[i]-ta[i])-(x[i]-tone[i]);
      const eps=(Math.abs(x[i])+Math.abs(a[i])+Math.abs(tone[i])+Math.abs(ta[i]))*2**-24;
      if (Math.abs(noise)>eps+2e-15) residualRoundFailures++;
      residualDelta+=noise*noise;
    }
    report.connected={...difference(x,a),outside,outsideChanged,centresChanged,residualRoundFailures,
      residualDeltaDb:power(x)>0 ? powerDb(residualDelta/x.length/power(x)) : null};
    report.breath={...difference(x,b),outsideChanged:breathOutsideChanged};
    if (deep) report.detail=detail(code,[x,a,tone,ta,b,noLock],stats);
  }
  return {report,out:x};
}
