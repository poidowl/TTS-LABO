import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, copyFileSync,
  mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { wav, readMono } from "../concepts/akina/neon/audio.mjs";
import { compile, extract, inspectScore, render } from "../concepts/akina/neon/score.mjs";
import { buildDm02Bytes, decodeDm02 } from "../concepts/akina/neon/codec.mjs";
import { audition } from "../concepts/akina/neon/lab.mjs";
import { splitSource, project } from "../concepts/akina/neon/layers.mjs";

const cli = fileURLToPath(new URL("../concepts/akina/akina.mjs", import.meta.url));
function close(a, b, tol = 1e-10) {
  assert.equal(a.length, b.length);
  for (const [i, x] of a.entries())
    assert.ok(Math.abs(x - b[i]) < tol, "sample " + i);
}

test("Acoustic layers and projections close independently, through the first and final sample", () => {
  for (const length of [1, 470, 480, 481, 8194]) {
    const src = Float64Array.from({ length }, (_, i) =>
      i === 0 || i === length - 1 ? .7 : .18 * Math.sin(i * .06) + .03 * Math.cos(.0003 * i * i));
    const z = new Float64Array(length);
    const { rebuilt, ridge, attack, diffuse } = splitSource(src);
    close(rebuilt, src);
    close(ridge.map((x, i) => x + attack[i] + diffuse[i]), src);
    for (const [a, b, ratio] of [[src,z,1], [z,z,1], [src,src,.5], [src,src.map(x=>x*2),.2]]) {
      const {keep, other} = project(src, a, b);
      close(keep, src.map(x => x * ratio));
      close(other, src.map(x => x * (1-ratio)));
    }
  }
  assert.throws(() => splitSource([NaN]));
  assert.throws(() => project([1], [], [1]));
});

test("AKINA rows, kana, and reordering compile to playable Neon gestures", () => {
  const say = compile("AKINA NEON 1\nSAY めがくりくりのこ");
  assert.deepEqual(compile(extract(say)), say);
  const s = "AKINA NEON 1\nROW 300 -38 500 2000 3200 0 0 0.4\nREST 2\n";
  const score = compile(s + "PLAY 1 3\nPLAY 0 2");
  assert.equal(inspectScore(score).length, 4);
  assert.deepEqual(score.subarray(32,40), compile(s).subarray(16,24));
  const a = audition(score);
  assert.deepEqual(a, decodeDm02(score));
  const { tracks } = render(score);
  close(audition(score, "cloud_noi,unv_ola"),
    tracks.cloud_noi.map((x, i) => x + tracks.unv_ola[i]));
  for (const keys of ["vt_per,vt_per","unknown","__proto__",""])
    assert.throws(() => audition(score, keys));
  for (const text of [s+"PLAY 1 4",s+"PLAY -1 3",s.replace("300","630"),
    s.replace("500","NaN"),s+"REST 1e9",s+"PLAY 1 2\nREST 2",s+"SAY abc"])
    assert.throws(() => compile(text));
  for (const b of [buildDm02Bytes([{}], 24000),buildDm02Bytes([],48000),
    buildDm02Bytes([{}],48000,240),Buffer.concat([score,Buffer.from([0])]),score.subarray(0,-1)])
    assert.throws(() => render(b));
});

test("Mono PCM16 roundtrips at unity gain. Reject unknown layouts, truncation and rates", () => {
  const pcm = Float32Array.from([-1, -.5, 0, .5, 32767/32768]);
  const {bytes, clipped} = wav(pcm);
  assert.equal(clipped, 0);
  assert.deepEqual(readMono(bytes),pcm);
  for (const pos of [20,22,24,32,34]) {
    const b = Buffer.from(bytes); b.writeUInt16LE(0,pos);
    assert.throws(() => readMono(b));
  }
  assert.throws(() => readMono(bytes.subarray(0,-2)));
  assert.equal(wav([1,-2]).clipped,2);
});

test("Fresh process replays both scores and projected pair without source or analysis files", t => {
  const root = mkdtempSync(join(tmpdir(), "neon-"));
  t.after(() => rmSync(root, {recursive:true,force:true}));
  const tool = (...args) => execFileSync(process.execPath,[cli,"neon",...args],
    {cwd:root,stdio:"pipe",encoding:"utf8"});
  const input = Float64Array.from({length:480*32+19}, (_,i) =>
    i<5500 ? .15*Math.sin(2*Math.PI*280*i/48000) :
      i<9500 ? .05*Math.sin(i*i*.018) : 0);
  writeFileSync(join(root,"in.wav"),wav(input).bytes);
  const meta=JSON.parse(tool("study","in.wav","first"));
  assert.equal(meta.frames,33);
  assert.equal(readFileSync(join(root,"first",".gitignore"),"utf8"),"*\n");
  assert.ok(meta.directSumMaxError<1e-10 && meta.fs01SumMaxError<1e-6);
  assert.ok(meta.neon.maxErrorAfterLimiter<1e-6 && meta.guidedSumMaxError<1e-10);
  assert.equal(JSON.parse(readFileSync(join(root,"first","pitch.json"))).length,33);
  assert.deepEqual(readFileSync(join(root,"first","rebuilt.wav")),wav(input).bytes);
  assert.throws(() => tool("study","in.wav","first"));
  mkdirSync(join(root,"score"));
  for (const file of ["body.akina","partials.koe","take.json"])
    copyFileSync(join(root,"first",file), join(root,"score",file));
  renameSync(join(root,"in.wav"),join(root,"hidden"));
  tool("replay","score","second");
  const files=readdirSync(join(root,"second")).filter(f=>f.endsWith(".wav"));
  assert.equal(files.length,15);
  for (const f of files) {
    const bytes=readFileSync(join(root,"second",f));
    assert.equal(readMono(bytes).length,input.length);
    assert.ok(bytes.equals(readFileSync(join(root,"first",f))), f);
  }
  tool("compile","score/body.akina","again.dm02");
  tool("extract","again.dm02","again.akina");
  assert.ok(readFileSync(join(root,"again.akina")).equals(readFileSync(join(root,"score/body.akina"))));
  tool("render","again.dm02","three.wav","three");
  assert.equal(readMono(readFileSync(join(root,"three.wav"))).length,33*480);
});
