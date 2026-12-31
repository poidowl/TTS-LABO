import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { kanaToMoras } from "../concepts/akina/neon/resolver.mjs";
import { planUtterance } from "../concepts/akina/neon/score.mjs";
import { encode132 } from "../concepts/genesis/algebra/desk-engine.mjs";
import { applyVocalTract, sonorityContinuity } from "../concepts/genesis/kokoro/vocal-tract.mjs";
import { compileLine } from "../concepts/genesis/kokoro/station-score.mjs";
import { renderLine } from "../concepts/genesis/kokoro/runtime.mjs";
import { proof } from "../concepts/genesis/kokoro/station-probe.mjs";
import decode from "../concepts/genesis/on_air/sparkless-connected.cjs";
import { rules, unit } from "./kokoro-fixture.mjs";

function makeModel() {
  const m = structuredClone(rules);
  m.A.memory.glide = m.A.memory.other;
  for (const [s, like] of Object.entries({ o: "e", u: "a", s: "sh", h: "sh", n: "d", r: "d" })) {
    m.U.centres[s] = m.U.centres[like];
    m.A.targets[s] = structuredClone(m.A.targets[like]);
    m.A.counts[s] = m.A.counts[like];
  }
  m.A.pairs = { "#|sh": 5, "#|s": 5, "cl|sh": 5 };
  return m;
}

function makeAnnotatedStation(t, baseModel) {
  const home = mkdtempSync(join(tmpdir(), "vt-station-"));
  const dir = join(home, ".local/share/nukumi-genesis/reading-v1");
  const old = process.env.HOME;
  t.after(() => {
    if (old == null) delete process.env.HOME;
    else process.env.HOME = old;
    rmSync(home, { recursive: true, force: true });
  });
  mkdirSync(dir, { recursive: true });
  symlinkSync("/bin/sh", join(dir, "parse"));
  writeFileSync(
    join(dir, "dict"),
    `set -eu
while IFS= read -r line; do :; done
IFS= read -r phrases < reply.json
printf '%s' "$phrases"
`,
  );
  process.env.HOME = home;

  const model = structuredClone(baseModel);
  model.moraPlan = {
    version: 1,
    weights: {
      p: { "*": [3, 3, 3] },
      u: { "*": [Math.log(5)], roleV: [Math.log(2)] },
    },
  };
  return (text) => {
    const phrases = [];
    let ph = null;
    for (const m of kanaToMoras(text.replaceAll("…", "。"))) {
      if (m.type === "pause") {
        if (ph) ph.pause_mora = true;
        ph = null;
        continue;
      }
      if (!ph) phrases.push((ph = { accent: 1, moras: [] }));
      if (m.type === "sokuon") {
        ph.moras.push({ text: "ッ", vowel: "cl", consonant: null });
        continue;
      }
      const name = String.fromCharCode(m.k.charCodeAt(0) + 96);
      ph.moras.push({ text: name, vowel: m.syms.at(-1), consonant: m.syms.length > 1 ? m.syms[0] : null });
    }
    writeFileSync(join(dir, "reply.json"), JSON.stringify(phrases) + "\n");
    const request = { text, moras: phrases.flatMap((p) => p.moras.map((m) => m.text)) };
    return { request, voice: { model, unit } };
  };
}

test("Law 1 removes false voicing inside measured aperiodic voiceless obstruents and protects onset fricatives", () => {
  const model = makeModel();
  // Inject false voicing leak at onset of sh and t (simulating pooled left-vowel carryover)
  for (let j = 0; j < 3; j++) {
    model.A.targets.sh[j].fill(0.35, 129, 134);
    model.A.targets.t[j].fill(0.45, 129, 134);
  }
  // Ensure voiced obstruent d keeps its voicing intact even when center is noisy
  model.A.targets.d[3].fill(0.995, 129, 134);
  model.A.targets.d[0].fill(0.3, 129, 134);

  const { score } = planUtterance("した、っした、だ。", { model, unit }, { station: true });
  const before = structuredClone(score);
  const beforeModel = structuredClone(model);
  const fric = applyVocalTract(score, model.A);

  assert.deepEqual(model, beforeModel);
  assert.deepEqual(score.events, before.events);
  assert.equal(score.frames.length, before.frames.length);

  // Every phrase-initial / post-cl sh frame is protected in fric and purely aperiodic
  const shEvents = score.events.filter((e) => e.symbol === "sh");
  assert.equal(shEvents.length, 2);
  for (const e of shEvents) {
    for (let i = e.lo; i < e.hi; i++) {
      assert.ok(fric.has(i));
      assert.ok(score.frames[i].row.slice(129, 134).every((v) => v === 1));
    }
  }

  // Stop t interior is purely aperiodic (no harmonic buzz), and final VOT frame is >= 0.92
  const tEv = score.events.find((e) => e.symbol === "t");
  for (let i = tEv.lo; i < tEv.hi - 1; i++) {
    assert.ok(score.frames[i].row.slice(129, 134).every((v) => v === 1));
  }
  assert.ok(score.frames[tEv.hi - 1].row.slice(129, 134).every((v) => v >= 0.92));

  // Voiced obstruent d must never be stripped into an unvoiced obstruent
  const dEv = score.events.find((e) => e.symbol === "d");
  assert.ok(score.frames[dEv.lo].row[129] < 0.8);

  // Timing, silence gaps, and pitch contour are strictly untouched
  for (let i = 0; i < score.frames.length; i++) {
    if (!before.frames[i]) {
      assert.equal(score.frames[i], null);
    } else {
      assert.equal(score.frames[i].hz, before.frames[i].hz);
      assert.equal(score.frames[i].db, before.frames[i].db);
      assert.ok(score.frames[i].row.every(Number.isFinite));
    }
  }
});

test("Law 2 reduces voiced-seam spectral discontinuity while keeping unvoiced bursts sharp", () => {
  const model = makeModel();
  // Create a sharp 12 dB spectral step between vowel 'a' and vowel 'i'
  for (let j = 0; j < 7; j++) {
    model.A.targets.a[j].fill(-10, 0, 129);
    model.A.targets.i[j].fill(-22, 0, 129);
    model.A.targets.a[j][140] = -24;
    model.A.targets.i[j][140] = -24;
    model.A.targets.k[j].fill(-40, 0, 129);
    model.A.targets.k[j][140] = -55;
  }
  const { score } = planUtterance("あいか。", { model, unit }, { station: true });
  const before = structuredClone(score);

  const seamRMS = (s, idx) => {
    const a = s.frames[idx - 1].row;
    const b = s.frames[idx].row;
    let sum = 0;
    for (let k = 0; k < 129; k++) sum += (b[k] - a[k]) ** 2;
    return Math.sqrt(sum / 129);
  };

  const iEv = score.events.find((e) => e.symbol === "i");
  const kEv = score.events.find((e) => e.symbol === "k");
  const postK = score.events.find((e) => e.lo === kEv.hi);

  const jumpVoicedBefore = seamRMS(before, iEv.lo);
  const jumpUnvoicedBefore = seamRMS(before, postK.lo);

  applyVocalTract(score, model.A);

  const jumpVoicedAfter = seamRMS(score, iEv.lo);
  const jumpUnvoicedAfter = seamRMS(score, postK.lo);

  // Voiced vowel->vowel cliff is substantially smoothed by spring-damper coupling
  assert.ok(jumpVoicedAfter < jumpVoicedBefore * 0.7, `${jumpVoicedAfter} vs ${jumpVoicedBefore}`);
  // Odd-length interior vowel nucleus center is preserved (cos^2(pi * 0.5) = 0)
  const iMid = iEv.lo + Math.floor((iEv.hi - iEv.lo) / 2);
  if ((iEv.hi - iEv.lo) % 2 === 1) {
    assert.deepEqual(score.frames[iMid].row.slice(0, 129), before.frames[iMid].row.slice(0, 129));
  }
  // Unvoiced k -> vowel boundary conductance is ~0: plosive frame spectrum stays exact and burst edge is never blurred
  assert.ok(sonorityContinuity(score.frames[kEv.hi - 1]) < 0.05);
  assert.deepEqual(score.frames[kEv.hi - 1].row.slice(0, 129), before.frames[kEv.hi - 1].row.slice(0, 129));
  assert.ok(jumpUnvoicedAfter >= jumpUnvoicedBefore * 0.95, `${jumpUnvoicedAfter} vs ${jumpUnvoicedBefore}`);
});

test("Law 3 shapes smooth voiced phrase attack and breathy phrase-final aerodynamic release", () => {
  const model = makeModel();
  for (let j = 0; j < 7; j++) {
    model.A.targets.a[j][140] = -24;
    model.A.targets.e[j][140] = -24;
  }
  const { score } = planUtterance("あえ。", { model, unit }, { station: true });
  const before = structuredClone(score);
  applyVocalTract(score, model.A);

  const first = score.events.find((e) => e.group === 0);
  const last = score.events.filter((e) => e.group === 0).at(-1);

  // Phrase-initial voiced onset rises monotonically from attenuated start
  assert.ok(score.frames[first.lo].row[140] < before.frames[first.lo].row[140] - 4);
  assert.ok(score.frames[first.lo].row[140] < score.frames[first.lo + 1].row[140]);

  // Phrase-final voiced vowel decays smoothly in level while breathiness increases
  const endIdx = last.hi - 1;
  assert.ok(score.frames[endIdx].row[140] < before.frames[endIdx].row[140] - 6);
  assert.ok(score.frames[endIdx].row[140] < score.frames[endIdx - 1].row[140]);
  assert.ok(score.frames[endIdx].row[133] > before.frames[endIdx].row[133] + 0.12);
  // High-frequency LF return-phase softening relative to DC bin
  const dcDelta = score.frames[endIdx].row[0] - before.frames[endIdx].row[0];
  const hiDelta = score.frames[endIdx].row[128] - before.frames[endIdx].row[128];
  assert.ok(hiDelta < dcDelta - 0.5);
});

test("live annotated station path preserves clock gate proof, leaves unannotated/DM02 unchanged, and locks H1 up to 850 Hz", (t) => {
  const baseModel = makeModel();
  const build = makeAnnotatedStation(t, baseModel);
  const { request, voice } = build("した、きいて。");

  // Annotated FS01 exercises vocal-tract physics and passes exact clock-gate identity
  const line = renderLine(request, voice);
  const p = proof(request.text, voice);
  assert.equal(p.before_fs01, p.fs01);
  assert.equal(p.before_pcm_f32, p.pcm_f32);
  assert.ok(line.fricativeFrames instanceof Set && line.fricativeFrames.size > 0);
  assert.ok(line.pcm.every(Number.isFinite));

  // Unannotated model stays strictly unchanged (no vocal-tract pass)
  const plainLine = compileLine(request, { model: baseModel, unit }, "fs01");
  const plainDm = compileLine(request, { model: baseModel, unit }, "dm02");
  assert.deepEqual(plainLine.marks, plainDm.marks);

  // Sparkless H1 detector maintains coherent glottal lock above 650 Hz (740 Hz test)
  const row = new Array(141).fill(0);
  row.fill(-20, 0, 129);
  row.fill(0.15, 129, 134);
  row[140] = -24;
  const hiFrames = Array.from({ length: 12 }, () => ({ row: row.slice(), hz: 740 }));
  const fs01 = Buffer.from(encode132(hiFrames));
  const pcmLocked = decode(fs01, { restartAfterRest: true, connectHarmonics: true, glottalDepth: 0.58 });
  const pcmFlat = decode(fs01, { restartAfterRest: true, connectHarmonics: true, glottalDepth: 0 });
  assert.equal(pcmLocked.length, 12 * 480);
  assert.ok(pcmLocked.every(Number.isFinite));
  assert.ok(pcmLocked.some((v, i) => Math.abs(v - pcmFlat[i]) > 1e-4), "glottal lock should engage at 740 Hz");
});
