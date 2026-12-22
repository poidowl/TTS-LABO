#!/usr/bin/env python3
"""Create a single local, unsent, offline AKINA listening page. Use outside Git."""
import base64
import html
import json
import math
import os
import sys
import wave
from pathlib import Path

names = ['input', 'full', 'three', 'four', 'vt_per', 'vt_breath', 'cloud_per',
         'cloud_noi', 'air_noi', 'vfric_rel', 'unv_ola']
cols = ['f0', 'driveDb', 'f1', 'f2', 'f3', 'nasal', 'constr', 'place']

def load(folder, start, count):
    title = f'配信音と再合成　{start/100:g}〜{(start+count)/100:g} 秒'
    frames = json.loads((folder / 'frames.json').read_text('utf-8'))
    if not isinstance(frames, list) or not frames:
        raise ValueError('frames.json must contain a nonempty array')
    if not (0 <= start < start+count <= len(frames)) or count > 3000:
        raise ValueError("Select up to 30 seconds from the take in units of 10 ms")
    total = len(frames)
    frames = frames[start:start+count]
    controls = []
    for i,r in enumerate(frames):
        vals = [r.get(k, r.get(k.upper())) for k in cols]
        if not all(type(v) in (int,float) and math.isfinite(v) for v in vals):
            raise ValueError(f'Missing or invalid controls at row {i}')
        controls.append(vals)
    dsp = ['rebuilt', 'ridge', 'attack', 'diffuse']
    tracks = names.copy()
    if all((folder / (key+'.wav')).is_file() for key in dsp):
        tracks.extend(dsp)
    for key in ['hybrid','hybrid_other','guided','guided_other']:
        if (folder / (key+'.wav')).is_file():
            tracks.append(key)
    fs = ['partials', 'tones', 'residual']
    if all((folder / (key+'.wav')).is_file() for key in fs):
        tracks.extend(fs)
    pitch = []
    if (folder / 'pitch.json').is_file():
        estimates = json.loads((folder / 'pitch.json').read_text('utf-8'))
        if not isinstance(estimates,list) or len(estimates)!=total:
            raise ValueError('pitch.json must have one row per DM02 frame')
        for i, item in enumerate(estimates[start:start+count]):
            row = [item[k] for k in ['rawHz','foldedHz','medianHz','encodedHz']]
            if not all(type(v) in (int,float) and math.isfinite(v) for v in row):
                raise ValueError(f'Invalid estimate at row {i}')
            pitch.append(row)
    waves = []
    ns = None
    for name in tracks:
        with wave.open(str(folder / (name + '.wav'))) as f:
            if (f.getnchannels(), f.getframerate(), f.getsampwidth(), f.getcomptype()) != (1,48000,2,'NONE'):
                raise ValueError(f'{name}.wav must be mono PCM16 at 48 kHz')
            if ns is None:
                ns = f.getnframes()
            if not (total-1)*480 < f.getnframes() == ns <= total*480:
                raise ValueError(f'{name}.wav duration does not match controls')
            f.setpos(start*480)
            length = min(count*480, ns-start*480)
            buf=f.readframes(length)
            if len(buf)!=2*length:
                raise ValueError(f'{name}.wav is truncated')
            waves.append(base64.b64encode(buf).decode('ascii'))
    return html.escape(title), json.dumps([tracks, controls, waves, pitch], separators=(',',':'))

PAGE = r'''<!doctype html>
<html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>{{title}} · AKINA</title>
<style>
:root{color-scheme:dark;--bg:#0b121c;--paper:#111d2b;--rule:#283b50;--fg:#f0f6fe;--muted:#aabbd0;--cyan:#64e2d0;--warm:#ffc07a;--left:235px}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 -apple-system,BlinkMacSystemFont,"Hiragino Sans","Yu Gothic UI","Noto Sans CJK JP",sans-serif}
main{width:min(1200px,100%);margin:auto;padding:22px 26px 34px}
header,section>h2,.bar,.time,.strip,.status,.dials,.ends{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
header,.ends{justify-content:space-between}
.tag{font:700 13px ui-monospace,monospace;color:var(--cyan);letter-spacing:.14em;display:flex;gap:12px;align-items:center}
.tag svg{width:42px;height:23px}
h1{font-size:clamp(20px,2.3vw,29px);margin:10px 0 18px;line-height:1.35;overflow-wrap:anywhere}
h2{font-size:17px;margin:0}p,small,.soft{font-size:13px;color:var(--muted);margin:0}
button{font:inherit;appearance:none;font-weight:600;border:1px solid #34485f;background:#18283b;color:var(--fg);padding:8px 14px;border-radius:9px;cursor:pointer;touch-action:manipulation}
button:hover{border-color:#eaf8ff}
:focus-visible{outline:3px solid #ffe58c;outline-offset:2px}
button[aria-pressed=true]{background:#173d3d;color:#b3fff3;border-color:var(--cyan)}
.presets{display:grid;gap:10px;grid-template-columns:repeat(4,minmax(0,1fr))}
.preset{padding:12px 15px 14px;display:grid;grid-template-columns:auto 1fr;align-items:center;column-gap:12px;text-align:left;border-radius:13px;min-height:88px;background:#132132}
.preset i{font:normal 32px "Apple Color Emoji","Noto Color Emoji",sans-serif;grid-row:1/3}
.preset b{font-size:clamp(15px,1.55vw,20px);white-space:nowrap}
.preset small{font-size:13px;font-weight:500}
.preset[aria-pressed=true]{background:color-mix(in srgb,var(--ink) 12%,#121d2a);border-color:var(--ink);color:var(--ink);box-shadow:inset 0 2px var(--ink)}
.preset[aria-pressed=true] small{color:var(--fg)}
.tip{padding:8px 0 10px}
section{border:1px solid var(--rule);border-radius:15px;background:var(--paper);overflow:hidden}
.bar{padding:12px 15px;gap:8px;border-bottom:1px solid var(--rule)}
#play{width:112px;background:var(--cyan);color:#073131;border:1px solid var(--cyan)}
#play:hover{background:#c1fff6}
.time{font:600 18px ui-monospace,monospace;gap:6px;margin:0 auto 0 7px}
.time span{font-size:14px;color:var(--muted)}
#save{margin-left:auto}
#markA,#markB{font-size:13px;font-weight:500;padding:7px 11px}
.status{margin:10px 15px 0;justify-content:space-between}
.status b{font-size:15px;color:var(--cyan)}
small,button{line-height:1.45}
#message{color:#ffcd88;display:none;margin:8px 15px}
.timeline{position:relative;isolation:isolate;margin:4px 15px 0}
.strip{display:grid;grid-template-columns:var(--left) minmax(0,1fr);gap:0;position:relative;min-width:0;border-bottom:1px solid var(--rule)}
.plot{cursor:crosshair;touch-action:pan-y;width:100%;height:44px;display:block;min-width:0}
#axis{height:26px}
#mainwave{height:57px}
#pointer,#region,#ticks{position:absolute;left:var(--left);right:0;top:24px;bottom:0;pointer-events:none;z-index:2;overflow:hidden}
#pointer:before{content:"";background:#fff;width:1px;position:absolute;left:var(--pos,0%);top:0;bottom:0;box-shadow:0 0 5px #fff6}
#pointer:after{content:"";position:absolute;left:var(--pos,0%);top:0;transform:translateX(-50%);border:5px solid transparent;border-top-color:white}
#region{background:#ffe99a0b;border-inline:1px solid #eec06f;display:none}
#ticks{z-index:-1;display:flex;justify-content:space-between}
#ticks i{width:1px;background:#2a3b4d80}
#seek{width:100%;accent-color:var(--cyan);margin:0;height:23px;cursor:ew-resize}
#stem0,#stem3{border-top:2px solid var(--rule)}
.track{height:49px}
.track .name{display:flex;align-items:center;gap:9px;justify-content:space-between;padding-right:12px;min-width:0}
.track .name b,.track .name code{display:block;line-height:1.25}
.track .name b{font-size:14px}
.track .name code{font:12px ui-monospace,monospace;color:var(--muted)}
.track button{font-size:13px;padding:5px 8px;border-radius:7px}
.track .toggle{display:flex;align-items:center;gap:10px;background:none;flex:1;min-width:0;padding:2px 0;text-align:left;border:0;color:#c2d0e0}
.track .toggle span{min-width:0}
.track .toggle:before{content:"";flex:0 0 18px;width:18px;height:18px;border:1px solid #60758c;border-radius:6px;display:grid;place-content:center}
.track .toggle[aria-pressed=true]{color:var(--ink)}
.track .toggle[aria-pressed=true]:before{content:"✓";background:var(--ink);color:#092730;border-color:var(--ink);font-size:14px}
.track button[aria-pressed=true]:not(.toggle){color:var(--ink);border-color:var(--ink);background:color-mix(in srgb,var(--ink) 14%,var(--paper))}
.track.off canvas{opacity:.4}
#mainname{display:grid;gap:3px;padding-right:8px}
#mainname b{font-size:15px}
#mainname em{font:13px ui-monospace,monospace;color:var(--muted)}
#legend{padding:10px 15px 13px;display:flex;gap:11px;flex-wrap:wrap;font-size:13px;color:var(--muted)}
#legend b{color:var(--cyan)}#legend b+b{color:var(--warm)}
.frames{margin-top:15px;padding:15px}
.dials{display:grid;grid-template-columns:repeat(8,1fr);gap:1px;background:var(--rule);border:1px solid var(--rule);border-radius:9px;overflow:hidden;margin:12px 0}
.dials div{background:#101a27;min-width:0;padding:10px}
.dials span{color:var(--muted);display:block;font-size:13px}
.dials b{font:600 18px/1.65 ui-monospace,monospace;display:block;white-space:nowrap}
.dials div:first-child b{color:var(--cyan)}
summary{font-size:13px;color:var(--cyan);cursor:pointer;width:fit-content;margin:8px 0}
pre{overflow:auto;font-size:14px;line-height:1.6}
.step{display:flex;align-items:center;gap:8px}
.step button{font-size:14px;padding:5px 9px}
#cell{font:14px ui-monospace,monospace;white-space:nowrap}
footer{font-size:13px;color:var(--muted);margin-top:14px}
@media(max-width:1000px){.preset{padding:10px;column-gap:8px}.preset i{font-size:26px}.dials{grid-template-columns:repeat(4,1fr)}.time{font-size:16px}#save{margin-left:0}.bar button{font-size:14px;padding:7px 10px}}
@media(max-width:850px){.presets{grid-template-columns:repeat(2,1fr);gap:7px}.preset{min-height:74px}.preset b{font-size:17px}.time{margin-left:0}main{padding:14px}.bar{gap:6px}:root{--left:196px}.track .name{gap:4px}.track .toggle{gap:6px}.track button{font-size:12px}.track .name b{font-size:13px}.step{margin:6px 0}}
@media(max-width:620px){main{padding:12px 10px}.tag{font-size:11px;gap:5px}.tag svg{width:30px}header small{font-size:11px}.preset i{font-size:24px}.preset b{font-size:14px}.preset small{font-size:12px}.preset{padding:8px;column-gap:6px;min-height:66px}.tip{font-size:12px}.bar{padding:10px 8px}.time span{font-size:12px}#play{width:auto;min-width:85px}.time{font-size:16px}.bar button,#markA,#markB{padding:7px 8px;font-size:13px}#save{margin-left:auto}.timeline{margin:4px 8px 0}.track{height:55px}.track .name{padding-right:6px}.track .toggle{gap:4px}.track .name b{font-size:12px;white-space:nowrap}.track button:not(.toggle){padding:5px 4px;font-size:12px}.track .toggle:before{flex-basis:15px;width:15px;height:15px}.track .name code{font-size:11px}.status{margin:8px 8px 0;gap:4px}.status b{font-size:14px}.status small{font-size:12px}#legend{padding:10px 8px;gap:4px 10px;font-size:12px}:root{--left:165px}#mainname b{font-size:13px}.frames{padding:12px 9px}.dials div{padding:6px}.dials span{font-size:11px}.dials b{font-size:14px}.step{gap:5px}.step button{font-size:13px;padding:6px 7px}#cell{font-size:12px}footer{font-size:12px}}
@media(max-width:390px){.preset i{font-size:20px}.preset b{font-size:13px}.preset small{font-size:11px}.preset{padding:6px}.tag{font-size:10px}.bar{gap:4px}.bar button,#markA,#markB{font-size:12px;padding:7px 6px}#play{min-width:65px}.time{font-size:14px}.time span{font-size:11px}.dials b{font-size:12px}.dials span{font-size:10px}.track .name b{font-size:11px} :root{--left:153px}}
.listen-more{margin-bottom:13px;border-left:3px solid #84c9ff;padding-left:12px}
#direct h2{font-size:15px;color:#a8d6ff}
#direct p{margin:5px 0 0}
#direct .presets{margin-top:7px}
.dsp{text-wrap:balance;color:#d0e6ff;font-size:15px;padding:9px 6px;min-height:46px;line-height:1.45}
.dsp[aria-pressed=true]{color:#c7eaff;border-color:#84c9ff;background:#1a3c59}
#hybrid{margin-top:8px;border-left:3px solid #ff9dd0;padding-left:12px;display:grid;grid-template-columns:repeat(2,1fr);align-items:stretch;gap:6px}
#hybrid p{grid-column:1/-1;margin:0}#hybrid[hidden]{display:none}
#hybrid .dsp{color:#ffd7ee;padding:10px}
#hybrid .dsp[aria-pressed=true]{color:#ffcae5;background:#41263d;border-color:#ff9dd0}
#neon-label{font-size:13px;color:var(--muted);padding:6px 0;}
@media(max-width:850px){.dsp{padding:7px;font-size:14px}#hybrid{grid-template-columns:1fr;gap:5px}}
@media(max-width:620px){.listen-more,#hybrid{padding-left:8px}.dsp{padding:5px;font-size:13px}#direct p,#hybrid p{font-size:12px}#hybrid .dsp{padding:6px}.listen-more{margin-bottom:9px}}
#part{border-color:#dad78a;display:grid;grid-template-columns:1fr 1.45fr;gap:12px;align-items:center}
#part[hidden]{display:none}
#part h2{color:#e5e299;font-size:15px}
#fs{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}
#fs .dsp{color:#eeeab4}
#fs .dsp[aria-pressed=true]{color:#fdf7ac;background:#353522;border-color:#dad78a}
#chain h3{font-size:14px;font-weight:600;line-height:1.3;color:#d9cafa;margin:13px 0 8px}
#pitch{grid-template-columns:repeat(4,1fr);margin:7px 0}
#pitch div b{color:#d9cafa}
@media(max-width:850px){#part{grid-template-columns:1fr;gap:6px}#part p{font-size:12px}}
@media(max-width:620px){#fs .dsp{font-size:12px;padding:4px}#pitch span{font-size:11px}}
@media(max-width:390px){#fs .dsp{font-size:11px}#pitch span{font-size:10px}}
</style></head>
<body><main>
<header><div class="tag"><svg viewBox="0 0 42 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M2 10v4M8 6v12M14 2v20M20 9v6M26 4v16M32 7v10M38 10v4"/></svg>GENESIS · AKINA</div><small>DM02　48 kHz　10 ms / 行</small></header>
<h1>{{title}}</h1>
<nav aria-label="試聴の切り替え" class="presets">
<button class="preset" style="--ink:#ffada9"><i>🍎</i><b>解析に入れた音</b><small>入力 WAV</small></button>
<button class="preset" style="--ink:#c6b6ff"><i>🦍</i><b>Neon再合成</b><small>全7本</small></button>
<button class="preset" style="--ink:#64e2d0"><i>🎺</i><b>3本だけ</b><small>四天王なし</small></button>
<button class="preset" style="--ink:#ffc07a"><i>🐼</i><b>四天王だけ</b><small>4本</small></button>
</nav>
<p class="tip">押すと再生。同じ位置で音を切り替えられます。下の7本は、再合成するときに作られた成分です。</p>
<div id="sources" hidden>
<div id="direct" class="listen-more" hidden>
<h2>🍎 配信音の分解 · 基音推定なし</h2>
<nav class="presets" id="dsp" aria-label="配信音の分解と再合成"></nav>
<p>位相を保ったまま、時間と周波数の方向にどれだけ音が際立つかで3つに分けた推定です。3本の和は、🍎の配信音を再現します。</p>
</div>
<div id="hybrid" class="listen-more" hidden>
<p>配信音の各時間・周波数で、Neonの🎺と🐼の強さから、2つのグループに配分します。似た部分を聴き分ける実験です。実際の雑音と声が分けられたかは未確認です。</p>
</div>
<div id="part" class="listen-more" hidden>
<div><h2>FS01 · 基音推定なし</h2>
<p>10 ms ごとに52バイトの指示を読み、入力 WAV を使わずに鳴らします。乱数の種は共通です。</p></div>
<nav id="fs" aria-label="FS01 を使った再合成"></nav>
</div>
</div>
<section aria-label="再生とミキサー">
<div class="bar">
<button id="play">▶ 再生</button><button id="home">先頭</button>
<div class="time"><b id="clock"></b><span id="total"></span></div>
<button id="markA" title="現在地を区間の始点にする">始点 A</button><button id="markB" title="現在地を区間の終点にする">終点 B</button>
<button id="loop" aria-pressed="false">反復</button><button id="reset">全区間</button>
<button id="save" title="選択区間を現在の組み合わせで保存">↓ WAV</button>
</div>
<div class="status"><b id="now" aria-live="polite"></b><small id="span"></small></div>
<p id="message" role="alert"></p>
<div class="timeline" id="timeline">
<div id="ticks"></div><div id="region"></div><div id="pointer"></div>
<div class="strip"><small>位置を選ぶ</small><canvas id="axis" class="plot"></canvas></div>
<div class="strip"><div id="mainname"><b>試聴中の波形</b><em id="db"></em></div><canvas id="mainwave" class="plot"></canvas></div>
<div class="strip"><small>10 ms 刻み</small><input aria-label="再生位置" id="seek" type="range" min="0" step="1" value="0"></div>
<div id="neon-label" hidden>🦍 Neonを組み込んだ AKINA の7本</div>
</div>
<div id="legend"><b>🎺 上の3本</b><b>🐼 下の4本</b><span>左で入切。単独をもう一度押すと直前の組み合わせに戻ります。</span><span>波形は各段の高さに合わせて表示。試聴の音量比は保存しています。</span></div>
</section>
<section class="frames">
<div class="ends"><h2>🦍 Neon再合成の指示値</h2><div class="step"><button id="back">−10 ms</button><span id="cell"></span><button id="next">＋10 ms</button></div></div>
<div class="dials" id="dials"></div>
<p>F0 は解析器の推定値。0 は無声か無音の指定です。無声の行では「狭め／様式」が子音の作り方を表します。「駆動」は合成器への指示です。無音を示す全ゼロ行の F1〜F3 には符号の下限値が表示されます。</p>
<div id="chain" hidden><h3>Neon · 推定した F0 が合成器に渡るまで　Hz</h3>
<div id="pitch" class="dials"></div>
<p>各段階の推定値です。3行続けて有声なら、前後の行を含む中央値で中央の値を置き換えます。配信音の3分解と FS01 の合成にはこの推定値を使いません。</p></div>
<details id="details"><summary>この行の数値を丸めずに見る</summary><pre id="raw"></pre></details>
</section>
<footer>上部の時刻は抜粋区間の先頭からの相対時刻です。音声と指示値を含むローカル試聴用ファイルです。操作による外部送信はありません。WAV は選んだ区間を書き出します。</footer>
<noscript>この試聴には JavaScript が必要です。HTML を保存してブラウザで開いてください。</noscript>
</main>
<script id="payload" type="application/json">{{payload}}</script>
<script>
'use strict';
const $=id=>document.getElementById(id), all=s=>Array.from(document.querySelectorAll(s));
const [names,frames,data,pitch]=JSON.parse($('payload').textContent);
$('payload').remove();
const SR=48000, H=480, n=frames.length*H, dur=n/SR;
const inputLength=atob(data[0]).length/2;
const waves=data.map(str=>{
  const bytes=atob(str),samples=new Float32Array(n);
  for(let i=0;i<bytes.length&&i<n*2;i+=2){
    const v=bytes.charCodeAt(i)+bytes.charCodeAt(i+1)*256;
    samples[i>>1]=(v>=32768?v-65536:v)/32768;
  }
  return samples;
});
data.length=0;
if(inputLength<n)$('legend').append('入力 WAV の末尾に '+(n-inputLength)+' サンプルの無音を補って時間軸を揃えています。');
const labels=['声道の周期音','息と背景音','高域の周期音','高域の雑音','空気音','有声摩擦・破裂','無声子音'];
const modes=['🍎 解析に入れた音','🦍 Neon再合成・全7本','🎺 3本だけ・四天王なし','🐼 四天王だけ'];
const colors=['#ffada9','#c6b6ff','#64e2d0','#ffc07a'], sets=[-1,127,7,120];
const fsLabels={partials:'全成分',tones:'部分音だけ',residual:'残差帯域だけ'};
const dspLabels={...fsLabels,rebuilt:'分解した配信音の再合成・3本の和',ridge:'周波数方向に集中して続く音',attack:'短く立つ音',diffuse:'残り',hybrid:'配信音 → 🎺 側',hybrid_other:'配信音 → 🐼 側',guided:'FS01再合成 → 🎺 側',guided_other:'FS01再合成 → 🐼 側'};
const waveIndex=[0,1,2,3];
for(let i=11;i<names.length;i++){
  const name=names[i],hybrid=/^(hybrid|guided)/.test(name),fs=Object.hasOwn(fsLabels,name);
  const b=document.createElement('button');b.textContent=dspLabels[name];b.className='dsp';b.dataset.track=name;
  if(hybrid)$('hybrid').insertBefore(b,$('hybrid').querySelector('p'));else $(fs?'fs':'dsp').append(b);
  $(hybrid?'hybrid':fs?'part':'direct').hidden=false;$('sources').hidden=false;$('neon-label').hidden=false;
  sets.push(-i);waveIndex.push(i);modes.push((fs?'FS01 · ':hybrid||name==='rebuilt'?'':'配信音 · ')+dspLabels[name]);colors.push(fs?'#e5e299':hybrid?'#ffb7dc':'#84c9ff');
}
const fields=['f0','driveDb','f1','f2','f3','nasal','constr','place'];
const units=['推定 F0 · Hz','駆動 · dB','F1 · Hz','F2 · Hz','F3 · Hz','鼻音結合','狭め／様式','調音位置'];
const time=x=>x.toFixed(3)+' s', flag=(el,v)=>el.setAttribute('aria-pressed',String(v));
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
let mask=-1,solo=-1,before=-1,output=waves[0],current=0,lo=0,hi=dur,repeat=false;
let ctx,bufs,player=null,animation,request=0;
function message(s=''){$('message').textContent=s;$('message').style.display=s?'block':'none'}
function position(){
  if(!player)return current;
  let t=player.offset+Math.max(0,ctx.currentTime-player.start);
  return repeat&&t>=hi?lo+(t-lo)%(hi-lo):Math.min(t,dur);
}
function selected(){
  const i=sets.indexOf(mask);
  if(i!==-1)return [waveIndex[i]];
  return labels.map((_,j)=>4+j).filter(j=>mask&(1<<(j-4)));
}
function ramp(g,v){
  const t=ctx.currentTime;
  if(g.cancelAndHoldAtTime)g.cancelAndHoldAtTime(t);
  else{let val=g.value;g.cancelScheduledValues(t);g.setValueAtTime(val,t)}
  g.linearRampToValueAtTime(v,t+.008);
}
function pause(){
  request++;current=position();cancelAnimationFrame(animation);
  if(player){
    ramp(player.bus.gain,0);
    for(const node of player.nodes)node.stop(ctx.currentTime+.010);
    player=null;
  }
  $('play').textContent='▶ 再生';paint(current);
}
async function start(){
  const token=++request;
  try{
    if(!ctx){
      const Audio=window.AudioContext||window.webkitAudioContext;
      ctx=new Audio({sampleRate:SR});
      bufs=waves.map(w=>{const b=ctx.createBuffer(1,n,SR);b.getChannelData(0).set(w);return b});
    }
    await ctx.resume();
    if(token!==request || player)return;
    if(current>=dur || (repeat&&(current<lo||current>=hi)))current=repeat?lo:0;
    const startAt=ctx.currentTime+.015, active=selected();
    const bus=ctx.createGain();bus.gain.setValueAtTime(0,startAt);bus.gain.linearRampToValueAtTime(1,startAt+.005);bus.connect(ctx.destination);
    const gains=bufs.map((_,i)=>{const g=ctx.createGain();g.gain.value=active.includes(i)?1:0;g.connect(bus);return g});
    const nodes=bufs.map((b,i)=>{
      const s=ctx.createBufferSource();s.buffer=b;s.connect(gains[i]);s.loop=repeat;s.loopStart=lo;s.loopEnd=hi;
      s.start(startAt,current);return s;
    });
    nodes[0].onended=()=>{bus.disconnect();if(player&&player.nodes===nodes){current=dur;player=null;pause()}};
    player={bus,nodes,gains,start:startAt,offset:current};$('play').textContent='Ⅱ 停止';tick();
  }catch(e){message('音声の再生を開始できません。ブラウザでファイルを開き直してください。 '+e.message)}
}
function seek(t,autoplay=!!player){
  pause();
  if(repeat&&(t<lo||t>=hi))setRepeat(false);
  current=clamp(t,0,dur);paint(current);
  if(autoplay&&current<dur)start();
}
function tick(){if(player){paint(position());animation=requestAnimationFrame(tick)}}
const channels=[];
for(let j=0;j<7;j++){
  const track=document.createElement('div');track.className='strip track';track.id='stem'+j;
  track.style.setProperty('--ink',colors[j<3?2:3]);
  track.innerHTML='<div class="name"><button class="toggle"><span><b>'+labels[j]+'</b><code>'+names[4+j]+'</code></span></button><button class="solo" aria-label="'+labels[j]+'だけ聴く">単独</button></div><canvas class="plot" aria-hidden="true"></canvas>';
  $('timeline').append(track);
  const [toggle,one]=track.querySelectorAll('button');
  toggle.onclick=()=>{solo=-1;select((mask<0?0:mask)^(1<<j))};
  one.onclick=()=>{if(solo===j){solo=-1;select(before)}else{if(solo<0)before=mask;solo=j;select(1<<j)}};
  channels.push({track,toggle,one,canvas:track.querySelector('canvas')});
}
const presets=[...all('.preset'),...names.slice(11).map(k=>document.querySelector('[data-track="'+k+'"]'))];
presets.forEach((b,i)=>b.onclick=()=>{solo=-1;select(sets[i])});
function select(m,play=true){
  message();mask=m;
  const active=selected(),index=sets.indexOf(m);
  output=index>=0?waves[waveIndex[index]]:new Float32Array(n);
  if(index<0)for(const j of active)for(let i=0;i<n;i++)output[i]+=waves[j][i];
  if(player)player.gains.forEach((g,i)=>ramp(g.gain,active.includes(i)?1:0));
  else if(play&&mask!==0)start();
  const on=m<0?0:m;
  channels.forEach(({track,toggle,one},j)=>{
    const enabled=!!(on&(1<<j));flag(toggle,enabled);flag(one,solo===j);track.classList.toggle('off',!enabled);
  });
  presets.forEach((b,i)=>flag(b,index===i));
  $('now').textContent=index>=0?modes[index]:active.length===1?labels[active[0]-4]+' のみ':active.length===0?'すべてオフ・無音':'組み合わせ '+active.length+' 本';
  $('now').style.color=index>=0?colors[index]:'#e2ecff';
  const peak=draw($('mainwave'),output,index>=0?colors[index]:'#e2ecff');
  if(peak>1)message('選んだ音の合計が再生上限に届きます。WAV では上限を超える部分が切れます。');
  lastIndex=-1;paint(position());
}
const gaugesFor=(id,keys)=>keys.map(u=>{const cell=document.createElement('div');cell.innerHTML='<span>'+u+'</span><b></b>';$(id).append(cell);return cell.lastElementChild});
const gauges=gaugesFor('dials',units),pitchKeys=['rawHz','foldedHz','medianHz','encodedHz'];
const pitches=gaugesFor('pitch',['① 推定直後','② 折返し後','③ 中央値処理','④ 符号化後']);
if(pitch.length)$('chain').hidden=false;
let lastIndex=-1;
function paint(t){
  const i=clamp(Math.floor(100*t+1e-8),0,frames.length-1);
  $('pointer').style.setProperty('--pos','min(calc(100% - 1px),'+(100*t/dur)+'%)');
  $('clock').textContent=time(t);$('seek').value=i;
  if(i===lastIndex)return;lastIndex=i;
  const row=frames[i],end=(i+1)*H;
  let rms=0;for(let j=i*H;j<end;j++)rms+=output[j]**2;
  $('db').textContent=(rms?(10*Math.log10(rms/H)).toFixed(2):'−∞')+' dBFS / 10 ms';
  $('cell').textContent=i*10+'–'+(i+1)*10+' ms';
  row.forEach((v,j)=>{gauges[j].textContent=v.toFixed(j<5?2:4);gauges[j].title=String(v)});
  const nums=fields.map((k,j)=>k.padEnd(10)+row[j]);
  if(pitch.length){
    pitch[i].forEach((v,j)=>{pitches[j].textContent=v.toFixed(2);pitches[j].title=String(v);nums.push(pitchKeys[j].padEnd(10)+v)});
  }
  $('raw').textContent=nums.join('\n');
}
function draw(canvas,wave,color){
  const r=canvas.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2),w=Math.ceil(r.width*dpr),h=Math.ceil(r.height*dpr);
  canvas.width=w;canvas.height=h;const g=canvas.getContext('2d');
  if(!wave){
    const count=w/dpr<190?2:w/dpr<330?3:w/dpr<650?5:10;
    $('ticks').innerHTML='<i></i>'.repeat(count+1);
    g.scale(dpr,dpr);g.font='12px monospace';g.fillStyle='#b6c8db';g.textBaseline='middle';
    for(let i=0;i<=count;i++){
      g.textAlign=i===0?'left':i===count?'right':'center';g.fillText((dur*i/count).toFixed(dur<1?3:2),w*i/count/dpr,h/2/dpr);
    }
    return;
  }
  let peak=0;for(let i=0;i<n;i++)peak=Math.max(peak,Math.abs(wave[i]));
  const scale=h*.45/(peak||1);
  g.fillStyle='#365067';g.fillRect(0,h*.5,w,1);
  g.fillStyle=color;
  for(let x=0;x<w;x++){
    const a=Math.floor(x*n/w),b=Math.max(a+1,Math.floor((x+1)*n/w));
    let low=1e9,high=-1e9;
    for(let i=a;i<b;i++){low=Math.min(low,wave[i]);high=Math.max(high,wave[i])}
    if(high||low)g.fillRect(x,h*.5-high*scale,1,Math.max(1,(high-low)*scale));
  }
  return peak;
}
function redraw(){
  draw($('axis'));draw($('mainwave'),output,colors[sets.indexOf(mask)]||'#e2ecff');
  channels.forEach(({canvas},j)=>draw(canvas,waves[4+j],colors[j<3?2:3]));
  summary();
}
all('.plot').forEach(c=>c.onclick=e=>{const rect=c.getBoundingClientRect();seek(clamp(Math.floor((e.clientX-rect.left)/rect.width*frames.length),0,frames.length-1)/100)});
$('seek').max=frames.length-1;
let dragging=false;
$('seek').oninput=()=>{dragging=dragging||!!player;seek(+$('seek').value/100,false)};
$('seek').onchange=()=>{if(dragging)start();dragging=false};
$('total').textContent=' / '+time(dur);
$('play').onclick=()=>player?pause():start();$('home').onclick=()=>seek(repeat?lo:0);
$('next').onclick=()=>seek(Math.min(frames.length-1,lastIndex+1)/100,false);
$('back').onclick=()=>seek(Math.max(0,lastIndex-1)/100,false);
function summary(){
  $('span').textContent='A '+time(lo)+'　B '+time(hi);
  const el=$('region'),left=$('axis').offsetWidth;
  el.style.display=repeat||lo!==0||hi!==dur?'block':'none';
  el.style.left='calc(var(--left) + '+left*lo/dur+'px)';el.style.right=left*(1-hi/dur)+'px';
}
function setRepeat(v,t=position()){
  const playing=!!player;
  if(playing)pause();
  repeat=v;flag($('loop'),v);summary();
  current=repeat&&(t<lo||t>=hi)?lo:t;
  paint(current);
  if(playing)start();
}
$('loop').onclick=()=>setRepeat(!repeat);
$('markA').onclick=()=>{const t=position();lo=Math.min((frames.length-1)/100,Math.floor(t*100+1e-8)/100);if(lo>=hi)hi=dur;setRepeat(repeat,t)};
$('markB').onclick=()=>{const t=position();hi=Math.max(.01,Math.min(dur,Math.ceil(t*100-1e-8)/100));if(hi<=lo)lo=0;setRepeat(repeat,t)};
$('reset').onclick=()=>{const t=position();lo=0;hi=dur;setRepeat(false,t)};
$('save').onclick=()=>{
  const a=Math.round(lo*SR),b=Math.round(hi*SR),bytes=2*(b-a);
  const buf=new ArrayBuffer(bytes+44),v=new DataView(buf);
  const word=(x,str)=>{for(let i=0;i<str.length;i++)v.setUint8(x+i,str.charCodeAt(i))};
  word(0,'RIFF');v.setUint32(4,36+bytes,true);word(8,'WAVEfmt ');v.setUint32(16,16,true);
  v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,SR,true);v.setUint32(28,SR*2,true);
  v.setUint16(32,2,true);v.setUint16(34,16,true);word(36,'data');v.setUint32(40,bytes,true);
  for(let i=a;i<b;i++)v.setInt16(44+(i-a)*2,clamp(Math.round(output[i]*32768),-32768,32767),true);
  const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([buf],{type:'audio/wav'}));
  link.download='AKINA_'+selected().map(i=>names[i]).join('_')+'_'+Math.round(lo*1000)+'-'+Math.round(hi*1000)+'ms.wav';
  document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
};
document.addEventListener('keydown',e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.target.matches('button,summary,input'))return;
  if(e.code==='Space'){e.preventDefault();$('play').click()}
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();$(e.key==='ArrowLeft'?'back':'next').click()}
  if(/^[1-9]$/.test(e.key))presets[Number(e.key)-1]?.click();
});
let resize;window.addEventListener('resize',()=>{clearTimeout(resize);resize=setTimeout(redraw,60)});
select(-1,false);redraw();
</script></body></html>'''

def main():
    if len(sys.argv)!=5:
        raise SystemExit('usage: python3 listen.py DIR NEW.html START_ROW ROW_COUNT')
    title,payload=load(Path(sys.argv[1]), int(sys.argv[3]), int(sys.argv[4]))
    out=Path(sys.argv[2])
    if out.suffix.lower()!='.html':
        raise SystemExit('choose an .html output filename')
    output=PAGE.replace('{{payload}}', payload).replace('{{title}}',title)
    with out.open('x',encoding='utf-8') as f:
        os.fchmod(f.fileno(),0o600)
        f.write(output)
    print(f'{out}  {out.stat().st_size} bytes')
if __name__=='__main__':
    main()
