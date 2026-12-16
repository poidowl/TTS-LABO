#!/bin/sh
# 基音のアリバイを倍音の証言で検証する / Can relative harmonics predict H1 motion?
# From Astra after git fetch origin Summit:
# sh concepts/astra/koe-boundary/root-probe.sh [local.koe [new-output-directory]]
# Optional SUMMIT_SRC points to a checkout of the pinned source instead.
# Synthetic smoke test by default. No change to presets or KOE1 bytes.
# The median of unwrapped H2..H5 phase increments divided by harmonic
# number includes a common negative H1 term. Assigning part of it to H1
# is a hypothesis. Referencing every partial to H1 can itself create
# correlation. Compare all takes against one frozen frequency trajectory.
# A common reference cannot establish the physical origin of a shift.
# 低次倍音から基音の動きを推定する試作。基音を共通の物差しにすると
# 見かけの連動が生じるため、高次側だけを動かす対照も同時に出す。
# 係数は探索用。原音の復元や聴感の改善を保証しない。
set -eu
here=$(CDPATH= cd "$(dirname "$0")" && pwd)
prev=$here/../phase-smoothing
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export INPUT="${1:-}" OUT="${2:-}"
if [ -n "$INPUT" ]; then INPUT=$(realpath "$INPUT"); fi
if [ -n "$OUT" ]; then mkdir "$OUT"; OUT=$(cd "$OUT" && pwd); fi
c=concepts/koe/src/koe_codec.mjs
r=neon/solo02_kawaii/crystal_koe1_renderer.mjs
rev=63e868493b84eabe2100bfb9f2ea10d3a38816ac
for path in "$c" "$r"; do
  mkdir -p "$tmp/$(dirname "$path")"
  if [ -n "${SUMMIT_SRC:-}" ]; then
    cp "$SUMMIT_SRC/$path" "$tmp/$path"
  else
    git show "$rev:$path" > "$tmp/$path"
  fi
done
cd "$tmp"
test "$(git hash-object "$c")" = f1864d15731bf773efb19fe7d1f3e2cfef60e6f8
test "$(git hash-object "$r")" = c2758721e76d7a42f6b6fcfae4d354bbfcce8f75
cp "$r" "$(dirname "$r")/original.mjs"
cp "$c" "$(dirname "$c")/original.mjs"
git apply "$prev/01-lowPhase.patch" "$prev/02-encoder-probe.patch"
git apply "$here/support.patch" "$here/pitch.patch" "$here/relative.patch"
git apply "$here/clock.patch" "$here/hold.patch"
git apply - <<'PATCH'
--- a/neon/solo02_kawaii/crystal_koe1_renderer.mjs
+++ b/neon/solo02_kawaii/crystal_koe1_renderer.mjs
@@ -742,6 +742,9 @@
   }
 
   const out = new Float32Array(totalSamples);
+  const walk=new Float64Array(53), rate=new Float64Array(53);
+  let seed2=9876;
+  let anchor=0;
   let phase = 0.0;
   let vGate = 0.0;
   const atkSec = (opts.attackMs ?? 5.5) * 0.001;
@@ -820,6 +823,13 @@
 
     const phaseA = relPhase?.[fi] ?? relPhase?.[ni];
     const phaseB = relPhase?.[ni] ?? phaseA;
+    // Common shift estimated from relative H2..H5 increments, radians per fundamental.
+    let step=0;
+    if(opts.link && phaseA && phaseB && ni!==fi){
+      const v=[2,3,4,5].map(h=>(phaseB[h]-phaseA[h])/h).sort((a,b)=>a-b);
+      step=opts.link*(v[1]+v[2])*.5/(rightEdge(ni)-rightEdge(fi));
+    }
+    function rightEdge(i){return centered ? center(i) : i*hop;}
     const left = centered ? center(fi) : fi * hop;
     const right = centered ? center(ni) : left + hop;
     const start = fi === 0 ? 0 : Math.ceil(left);
@@ -848,6 +858,7 @@
       phase += (2 * Math.PI * f0Inst) / sr;
       if (phase > Math.PI) phase -= 2 * Math.PI;
 
+      if(opts.anchor && n>=left && n<right) anchor-=step;
       let voicedSample = 0.0;
       if (vGate > 1e-4) {
         for (let h = 1; h <= activeMaxH; h++) {
@@ -856,10 +867,16 @@
             const fh = h * f0;
             let ph = h * phase + harmDispPhase[h];
             if (phaseA && h < phaseA.length) {
-              ph = h * phase + phaseA[h] + u * (phaseB[h] - phaseA[h]);
+              ph = h * (phase+anchor*(h===1?1:opts.share??1)) + phaseA[h] + u * (phaseB[h] - phaseA[h]);
             } else if (fh > driftStartHz && phaseDriftHz > 0) {
               const depth = clamp((fh - driftStartHz) / 2200, 0, 1) * driftDepth;
-              ph += depth * Math.sin(2 * Math.PI * driftRate[h] * tSec + driftPh[h]);
+              if(opts.walk){
+                seed2=(Math.imul(seed2,1664525)+1013904223)>>>0;
+                rate[h]=.99*rate[h]+.244*(seed2/2147483648-1);
+                walk[h]+=2*Math.PI/sr*opts.walk*rate[h]*depth/1.85;
+                if(!opts.anchor && h>8 && n>=left && n<right) walk[h]+=h*step;
+                ph+=walk[h];
+              } else ph += depth * Math.sin(2 * Math.PI * driftRate[h] * tSec + driftPh[h]);
             }
             // A partial present only at A can run past the limit on the way to B.
             // Check the actual carrier, including vibrato. Preserve the default path.
PATCH
node --input-type=module <<'JS'
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {encodeWavToKoe} from './concepts/koe/src/koe_codec.mjs';
import {renderKoe1Crystal48k as play} from './neon/solo02_kawaii/crystal_koe1_renderer.mjs';
import {renderKoe1Crystal48k as stock} from './neon/solo02_kawaii/original.mjs';
const {INPUT,OUT}=process.env;
function fixture(){
  const x=Float32Array.from({length:24000},(_,i)=>{
    const a=2*Math.PI*325*i/24000;
    return .32*Math.sin(a+.25*Math.sin(a/23))+.12*Math.sin(2*a)+.08*Math.sin(3*a);
  });
  return encodeWavToKoe(x,24000,{hop:120,force:new Float64Array(200).fill(325)});
}
const b=INPUT?readFileSync(INPUT):fixture();
assert.deepEqual(play(b).samples,stock(b).samples);
const q={readLowPhase:true,centerRows:true,followPitch:true,guardCarriers:true,
         walk:90,midBalanceDb:5.8,highBalanceDb:8};
const render=p=>play(b,{...q,...p}).samples;
const base=render({});
const takes={base,upper:render({link:.45}),root:render({link:.45,anchor:true,share:0})};
assert.deepEqual(base,render({link:0,anchor:true,share:0}));
assert.deepEqual(takes.root,render({link:.45,anchor:true,share:0}));
for(const [id,y] of Object.entries(takes)){
  assert.equal(y.length,base.length);
  assert(y.every(Number.isFinite));
  if(!INPUT && id!=='base') assert(!y.every((v,i)=>v===base[i]));
  console.log(id,y.length,'samples at 48 kHz',y.every((v,i)=>v===base[i])?'same':'changed');
  if(!OUT) continue;
  const w=Buffer.alloc(44+2*y.length);
  w.write('RIFF'); w.writeUInt32LE(w.length-8,4); w.write('WAVEfmt ',8);
  for(const [p,v] of [[16,16],[24,48000],[28,96000],[40,2*y.length]]) w.writeUInt32LE(v,p);
  for(const [p,v] of [[20,1],[22,1],[32,2],[34,16]]) w.writeUInt16LE(v,p);
  w.write('data',36);
  y.forEach((v,i)=>w.writeInt16LE(Math.round(32767*Math.max(-1,Math.min(1,v))),44+2*i));
  writeFileSync(OUT+'/'+id+'.wav',w,{flag:'wx'});
}
JS
