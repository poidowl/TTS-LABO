import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { HEADER_BYTES, FRAME_BYTES } from "../concepts/koe/src/koe_codec.mjs";
import { synthSolo02 } from "../src/engines/solo02.mjs";
import { bakeCompleteAkina } from "../neon/solo02_kawaii/complete_akina.mjs";
import {
  FS01_SR,
  FS01_HOP,
  FS01_HEADER_BYTES,
  FS01_ROW_BYTES,
  parseFs01Bytes,
} from "../neon/fs01/fs01_codec.mjs";
import {
  AKINA_RESOLVER_SR,
  AKINA_RESOLVER_PRESETS,
  resolveKoeToAkinaFs01,
  renderAkinaResolverFs01,
  synthAkinaResolver,
} from "../neon/resolver/resolve_akina_fs01.mjs";
import { measureAirCaress1D } from "../src/air_caress.mjs";
import { measurePredictabilityProfile } from "../concepts/noise/anti_artifact.mjs";
import { evaluateMimi01 } from "../src/mimi_audit.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASTRA_PINNED_FS01_CODEC_SHA256 =
  "90e065ed332eee23655265ba74d3e135f5cc7e153833de1e6dace591d559a0a5";

test("neon/fs01/fs01_codec.mjs SHA256 stays untouched for Astra 124bfba0 pin", () => {
  const codecPath = path.resolve(__dirname, "../neon/fs01/fs01_codec.mjs");
  const digest = crypto.createHash("sha256").update(fs.readFileSync(codecPath)).digest("hex");
  assert.equal(digest, ASTRA_PINNED_FS01_CODEC_SHA256);
});

test("GUARDRAILS.md Rule 2.2 strict causality audit: mutating KOE1 >= t+2 causes zero byte or PCM leak through row t", () => {
  const text = "きょうもいちにち、おつかれさま。もうちょっとだけ、ここにいて。";
  const koeA = bakeCompleteAkina(synthSolo02(text, { rate: 0.88 }).koe, {
    f0Scale: 1.24,
    f0ShiftSt: -1.35,
    sweetRelease: true,
    spotlessClosure: true,
  });
  const koeB = new Uint8Array(koeA);
  const tPivot = 180;
  for (let off = HEADER_BYTES + (tPivot + 2) * FRAME_BYTES; off < koeB.length; off++) {
    koeB[off] ^= 0x5a;
  }

  const fsA = resolveKoeToAkinaFs01(koeA, "akina_resolver").fs01;
  const fsB = resolveKoeToAkinaFs01(koeB, "akina_resolver").fs01;

  const byteEnd = FS01_HEADER_BYTES + (tPivot + 1) * FS01_ROW_BYTES;
  for (let i = FS01_HEADER_BYTES; i < byteEnd; i++) {
    assert.equal(fsA[i], fsB[i], `Future leak in FS01 payload at byte ${i}`);
  }

  const pcmA = renderAkinaResolverFs01(fsA, "akina_resolver").samples;
  const pcmB = renderAkinaResolverFs01(fsB, "akina_resolver").samples;
  const safeSamples = tPivot * FS01_HOP + (FS01_HOP >> 1);
  for (let i = 0; i < safeSamples; i++) {
    assert.equal(pcmA[i], pcmB[i], `Future leak in decoded PCM at sample ${i}`);
  }
});

test("Akina Direct FS01 Resolver presets pass deterministic replay, standard FS01 interop, AirCaress, ERLE, and MIMI-0.1", () => {
  const text = "きょうもいちにち、おつかれさま。もうちょっとだけ、ここにいて。";

  for (const presetId of Object.keys(AKINA_RESOLVER_PRESETS)) {
    const res = synthAkinaResolver(text, { preset: presetId });
    assert.equal(res.sr, AKINA_RESOLVER_SR);
    assert.equal(res.sr, FS01_SR);
    assert.ok(res.fs01 instanceof Uint8Array);

    const parsed = parseFs01Bytes(res.fs01);
    assert.equal(res.samples.length, parsed.sampleCount);

    // Deterministic replay from standalone 52 B/hop FS01 bytes (Sparkless)
    const replay = renderAkinaResolverFs01(res.fs01, presetId);
    assert.equal(replay.samples.length, res.samples.length);
    for (let i = 0; i < replay.samples.length; i += 64) {
      assert.equal(replay.samples[i], res.samples[i]);
    }

    // Standard fs01_codec.mjs decode interoperability ({ sparkless: false })
    const stdDecode = renderAkinaResolverFs01(res.fs01, presetId, { sparkless: false });
    assert.equal(stdDecode.samples.length, res.samples.length);
    for (let i = 0; i < stdDecode.samples.length; i += 256) {
      assert.ok(Number.isFinite(stdDecode.samples[i]));
    }

    let maxAbs = 0;
    let maxDiff = 0;
    for (let i = 0; i < res.samples.length; i++) {
      const v = res.samples[i];
      assert.ok(Number.isFinite(v), `${presetId} non-finite sample`);
      const a = Math.abs(v);
      if (a > maxAbs) maxAbs = a;
      if (i > 0) {
        const d = Math.abs(v - res.samples[i - 1]);
        if (d > maxDiff) maxDiff = d;
      }
    }
    assert.ok(maxAbs > 0.15 && maxAbs <= 0.88, `${presetId} peak out of range: ${maxAbs}`);
    assert.ok(maxDiff < 0.18, `${presetId} click detected: maxDiff=${maxDiff}`);

    const caress = measureAirCaress1D(res.samples, res.sr);
    assert.equal(caress.electricClickFlag, false, `${presetId} electricClickFlag must be false`);
    assert.ok(caress.caressScorePct >= 70, `${presetId} AirCaress too low: ${caress.caressScorePct}`);

    const erle = measurePredictabilityProfile(res.samples, res.sr);
    assert.ok(erle.lowDb >= 15.0, `${presetId} erleLow too low: ${erle.lowDb.toFixed(1)}`);
    assert.ok(
      erle.lowDb - erle.airDb >= 10.0,
      `${presetId} ERLE drop too small: ${(erle.lowDb - erle.airDb).toFixed(1)}`,
    );

    const mimi = evaluateMimi01(res.samples, res.sr);
    assert.equal(
      mimi.rules.SOLO.status,
      "PASS",
      `${presetId} failed MIMI-0.1 SOLO: ${JSON.stringify(mimi.rules.SOLO)}`,
    );
  }
});

test("Anti-Goodhart 6 counterexamples + difficult phrase + held-out unseen sentences all pass MIMI-0.1 with zero clicks", () => {
  const stressCases = [
    ["high-pitch", "きょうもいちにち、ありがとう。", { preset: { f0ShiftSt: 2.0 } }],
    ["low-pitch", "よるのかぜが、しずかにふくね。", { preset: { f0ShiftSt: -3.5 } }],
    ["breathy-yoyen", "もうちょっとだけ、ここにいて。", { preset: "akina_resolver_yoyen" }],
    ["plosives-sibilants", "さしすせそ、たちつてと、ぱぴぷぺぽ、れで、とだ、しだ。", {}],
    ["long-vowels", "あーーーー、いーーーー、うーーーー、えーーーー、おーーーー。", {}],
    ["difficult-tail", "それでね、すこしだけ、よるのかぜをかんじたの。", {}],
    ["held-out-1", "あしたのあさは、あたたかいコーヒーをいれようね。", {}],
    ["held-out-2", "まどのそとで、あめがおとをたててふっているよ。", {}],
  ];

  for (const [label, text, opts] of stressCases) {
    const res = synthAkinaResolver(text, opts);
    let maxAbs = 0;
    let maxDiff = 0;
    for (let i = 0; i < res.samples.length; i++) {
      const v = res.samples[i];
      assert.ok(Number.isFinite(v), `${label} non-finite sample`);
      const a = Math.abs(v);
      if (a > maxAbs) maxAbs = a;
      if (i > 0) {
        const d = Math.abs(v - res.samples[i - 1]);
        if (d > maxDiff) maxDiff = d;
      }
    }
    assert.ok(maxAbs > 0.10 && maxAbs <= 0.88, `${label} peak out of range: ${maxAbs}`);
    assert.ok(maxDiff < 0.18, `${label} click detected: maxDiff=${maxDiff}`);

    const caress = measureAirCaress1D(res.samples, res.sr);
    assert.equal(caress.electricClickFlag, false, `${label} electricClickFlag must be false`);

    const mimi = evaluateMimi01(res.samples, res.sr);
    assert.equal(
      mimi.rules.SOLO.status,
      "PASS",
      `${label} failed MIMI-0.1 SOLO: ${JSON.stringify(mimi.rules.SOLO)}`,
    );
  }
});
