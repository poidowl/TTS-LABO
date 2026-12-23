#!/usr/bin/env node
// Local diagnostics only. No audio, plans, scores or tables are saved.
import {readFileSync,statSync} from "node:fs";
import {join} from "node:path";
import {parseArgs} from "node:util";
import {withSource,PIN} from "./source.mjs";
import {inspectPlan,examples} from "./plan.mjs";
import {inspectDm} from "./dm02.mjs";
import {inspectFs} from "./fs01.mjs";

const usage=`node tools/voice-trace/run.mjs [入力] [--ref 版] [--detail] [--json]
  入力省略                 人工音で母音・高い声の入り・開放音を検査
  --voice DIR             voice.laws.json と units.json から単音・反復を検査
    --request FILE        局の {text,moras,direction?} を一度だけ計画
  --plan FILE             同じ frames から DM02 と FS01 を比較
  --dm02 FILE             8バイト指示を検査
  --fs01 FILE             132バイト指示を検査（追加モデルなし）
  --detail                FS01 の揺れと残差の同期を検算（Python 3 + NumPy）
  --no-announcer          DM02 の司会補正を外す
  --ref REF               信頼するローカルの Genesis コミット・ブランチ
                          既定 ${PIN}
  --json                  集計のみを標準出力へ。ネットワーク・音声出力なし`;
const file={type:"string"},flag={type:"boolean"};
const readJson=(path)=>{
  const st=statSync(path);
  if(!st.isFile()||st.size>32*1024*1024)throw Error("32 MiB 以下の JSON ファイルにしてください");
  try {return JSON.parse(readFileSync(path,"utf8"));}
  catch {throw Error("入力の JSON が読めません");}
};
const bin=path=>{
  const st=statSync(path);
  if(!st.isFile()||st.size>16+132*3000)throw Error("30 秒以内の符号ファイルが必要です");
  return readFileSync(path);
};
function validate(options) {
  const sources=["voice","plan","dm02","fs01"].filter(k=>k in options);
  if (sources.length>1) throw Error("入力は1種類だけ指定。共通計画の検査には --plan または --voice を使用");
  if (options.request && !options.voice)throw Error("--request は --voice と一緒に指定");
  if (options.dm02 && options.detail)throw Error("--detail は FS01 を含む入力に指定");
  if (options.fs01 && options["no-announcer"])throw Error("--no-announcer は DM02 を含む入力に指定");
  for(const v of Object.values(options)) if(v==="")throw Error("空の引数は使えません");
}
async function inspect(api,o) {
  const config={announcer:!o["no-announcer"],detail:!!o.detail};
  if(o.dm02) return [{label:"DM02",dm02:(await inspectDm(api,bin(o.dm02),config.announcer)).report}];
  if(o.fs01) return [{label:"FS01",fs01:inspectFs(api,bin(o.fs01),config.detail).report}];
  let cases;
  if(o.voice){
    const voice=api.voice.loadVoice(join(o.voice,"voice.laws.json"),join(o.voice,"units.json"));
    const tasks=o.request ? [{label:"局の指定発話",request:readJson(o.request)}] :
      ["あ","か","さ","は","し","あああ","ははは"].map(text=>({
        label:text,request:{text,moras:[...text].map(x=>String.fromCodePoint(x.codePointAt(0)+96))}
      }));
    cases=tasks.map(({label,request})=>{
      try {
        const {score,marks}=api.plan.compileLine(request,voice,"dm02");
        return {label,frames:score.frames,marks};
      } catch {
        if(o.request) throw Error("指定発話を計画できません。読みとモーラ、対応音素を確認してください");
        return {label,skipped:"計画できない読み。表と対応音素を確認"};
      }
    });
    if(!cases.some(x=>x.frames))throw Error("検査用の読みを計画できません。表と対応音素を確認してください");
  } else if(o.plan){
    const input=readJson(o.plan);
    cases=[{label:"指定計画",frames:input?.frames??input}];
  } else cases=examples();
  const result=[];
  for(const {label,frames,marks,skipped} of cases) {
    result.push(skipped ? {label,skipped} : {label,...await inspectPlan(api,frames,{...config,marks})});
  }
  return result;
}

const fmt=(x,n=2)=>Number.isFinite(x)?x.toFixed(n):"測定外";
const when=xs=>xs.slice(0,3).map(x=>x.ms+"ms").join("、")+(xs.length>3?" ほか":"");
function show(r){
  const lines=["検査対象  "+r.ref,"48 kHz / 10 ms　数値は原因候補の絞り込み用。聴感の合否は判定しません。"];
  const next=new Set();
  for(const {label,plan:p,dm02:d,fs01:f,skipped} of r.cases){
    lines.push("\n■ "+label);
    if (skipped){lines.push("  未測定　"+skipped);continue;}
    if(p){
      const h=p.highBandDeltaBytes,v=p.highBandDeltaSamples;
      lines.push(`  同一計画　高域+6 dB の伝達　DM02 ${h.dm02} B / ${v.dm02}点　FS01 ${h.fs01} B / ${v.fs01}点　DM02 F1対照 ${p.firstFormantControlBytes} B / ${p.firstFormantControlSamples}点`);
      if(p.boundedHz.length)lines.push("  DM02 符号化時の音高制限　"+p.boundedHz.length+"行　"+when(p.boundedHz));
      if(p.moras){
        const marked=p.moras.filter(m=>m.leadingVoicedMs || m.folds || m.repeatStarts);
        for(const m of marked.slice(0,5)) lines.push(
          `    ${m.mora}拍目（${m.ms}ms〜、核 ${m.nucleusMs}ms）　子音先頭の有声指示 ${m.leadingVoicedMs}ms　折り返し ${m.folds} 回　連続開放 ${m.repeatStarts} 組`);
        if(marked.length>5)lines.push("    残りの時刻は --json で確認");
        if(marked.some(m=>m.leadingVoicedMs))next.add("子音先頭が有声。→ 無声を想定した箇所に限って学習区間と有声判定を確認");
      }
      if(!h.dm02 && !v.dm02 && h.fs01 && v.fs01 && p.firstFormantControlBytes && p.firstFormantControlSamples)next.add("高域の変更が DM02 指示に届かない。→ 符号化で渡す情報を確認");
    }
    if(d){
      lines.push(`  DM02（司会補正${d.announcer?"あり":"なし"}） 描画中の基音折り返し ${d.folds.length} 回　開放指示 ${d.releases.length} 回　連続開放 ${d.repeats.length} 組　7本の加算 ${d.additive?"一致":"要確認"}`);
      if(d.clipSamples)lines.push("  非線形処理あり　"+d.clipSamples+" 点。加算の一致を前提にしない");
      for(const e of d.folds.slice(0,3))
        lines.push(`    ${e.ms}ms ${e.stage}　要求 ${fmt(e.requested)} → ${fmt(e.actual)} Hz　同じ行の最終値 ${fmt(e.finalHz)} / 範囲内に止める対照 ${fmt(e.controlHz)} Hz`);
      if(d.folds.length)next.add("基音が範囲外へ動いた。→ 最終音高と範囲内に止めた対照を照合");
      if(d.repeats.length){
        lines.push("    開きの途中で複数回　"+when(d.repeats));
        next.add("連続開放あり。→ 個別の開放と摩擦の時刻を確認。vfric_rel 全体を削らない");
      }
      if(!d.additive)next.add("加算差あり。→ リミッターと再生経路を先に照合");
    }
    if(f){
      lines.push(`  FS01　同期 ${f.locked} / ${f.frames} 行　第1成分以外を選択 ${f.other.length} 行`);
      if(f.other.length)next.add("第1成分と異なる同期先あり。→ 選択時刻と周波数を確認");
      const a=f.connected;
      if(!a) lines.push("    この版には連結試作なし。比較は未実施");
      else {
        lines.push(`    連結で動いた基準点 ${a.centresChanged}　外側 ${a.outsideChanged}/${a.outside}　残差の丸め幅超過 ${a.residualRoundFailures}　息調整で動いた外側 ${f.breath.outsideChanged}`);
        if(a.centresChanged || a.outsideChanged || a.residualRoundFailures || f.breath.outsideChanged)
          next.add("変更していないはずの区間に差あり。→ 連結・息調整の適用条件を確認");
        if(f.detail){
          const {spectrum:s,sync,stableFrames}=f.detail;
          const bands=s?.relativeDb;
          if(bands?.stock.all && bands.connected.all)lines.push(`    各倍音の上下70〜130 Hz　${fmt(bands.stock.all[2])} → ${fmt(bands.connected.all[2])} dB（${s.runs}区間）`);
          else lines.push("    第1成分の連続区間が短いか、エネルギー不足。揺れの比較は測定外");
          if(sync)lines.push(`    息の同期指標　通常 ${fmt(sync.stock,3)}　連結 ${fmt(sync.connected,3)}　息のみ ${fmt(sync.breath,3)}　同期なし ${fmt(sync.zero,3)}（${stableFrames}行）`);
          else lines.push("    強い同期が3行続かず、息の比較は測定外");
        } else next.add("母音でも気になる場合は --detail で倍音のつなぎと息の周期性を分ける");
      }
    }
  }
  if(next.size)lines.push("\n次に見る箇所",...[...next].map(x=>"  "+x));
  return lines.join("\n");
}
try {
  const {values:o}=parseArgs({options:{voice:file,request:file,plan:file,dm02:file,fs01:file,
    ref:file,detail:flag,json:flag,"no-announcer":flag,help:{...flag,short:"h"}}});
  if(o.help)console.log(usage);
  else {
    validate(o);
    const report=await withSource(o.ref??PIN,async api=>({ref:api.sha,cases:await inspect(api,o)}));
    console.log(o.json ? JSON.stringify(report,null,2) : show(report));
  }
} catch(e) {
  const message=e.code==="ENOENT" ? "入力ファイルが見つかりません" :
    e instanceof SyntaxError ? "JSON または対象のソースを読み込めません" : e.message;
  console.error("検査できません　"+message.split("\n")[0].slice(0,240));
  process.exitCode=1;
}
