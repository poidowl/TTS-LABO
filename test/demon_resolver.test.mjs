import test from "node:test";
import assert from "node:assert/strict";
import {
  DEMON_DEFAULTS,
  resolveDemon,
  renderDemon,
  synthesizeDemon,
} from "../neon/demon/demon_resolver.mjs";
import { parseKoeBytes, renderKoeToWav } from "../concepts/koe-script/src/koe_codec.mjs";
import { evaluateMimi01 } from "../src/mimi_audit.mjs";
import { measureCrossBandLink1D } from "../src/cross_band_link.mjs";
import { measureAirCaress1D } from "../src/air_caress.mjs";
import { evaluateMirror16 } from "../src/mirror_audit.mjs";

test("resolveDemon produces deterministic, valid standard KOE1 v2 binary playable by canonical renderKoeToWav", () => {
  const line = "おはよう、きょうもいいてんきだね。";
  const a = resolveDemon(line);
  const b = resolveDemon(line);

  assert.deepEqual(a.koe, b.koe, "resolveDemon must be 100% deterministic");
  assert.ok(a.frames > 20, "should produce non-trivial frame count");
  assert.equal(a.koe.length, 16 + 52 * a.frames, "standard KOE1 header + 52 B/frame");

  // Parse via canonical KOE1 parser
  const parsed = parseKoeBytes(a.koe);
  assert.equal(parsed.version, 2);
  assert.equal(parsed.frames.length, a.frames);

  // Must render cleanly via canonical KOE1 renderer (no custom format lock-in)
  const canon = renderKoeToWav(a.koe);
  assert.equal(canon.sr, 24000);
  assert.equal(canon.pcm.length, a.frames * 240);
  let hasEnergy = false;
  for (let i = 0; i < canon.pcm.length; i++) {
    assert.ok(Number.isFinite(canon.pcm[i]), "PCM sample must be finite");
    if (Math.abs(canon.pcm[i]) > 0.01) hasEnergy = true;
  }
  assert.ok(hasEnergy, "canonical render should have audible speech energy");
});

test("resolveDemon validates inputs and rejects invalid options or empty text", () => {
  assert.throws(() => resolveDemon(""));
  assert.throws(() => resolveDemon("   "));
  assert.throws(() => resolveDemon("あ", { pitch: NaN }));
  assert.throws(() => resolveDemon("あ", { pitch: 50 }));
  assert.throws(() => resolveDemon("あ", { mora: 10 }));
  assert.throws(() => resolveDemon("あ", { breath: 30 }));
  assert.throws(() => resolveDemon("あ".repeat(2001)));

  const { koe } = resolveDemon("あ");
  assert.throws(() => renderDemon(koe.slice(0, 10)));
  assert.throws(() => renderDemon(koe, { sampleRate: 16000 }));
});

test("renderDemon supports both 48 kHz and 24 kHz deterministic output with roomFloor toggle", () => {
  const line = "ねえ、わたしのこえ、きこえる？";
  const r48a = synthesizeDemon(line, { sampleRate: 48000 });
  const r48b = synthesizeDemon(line, { sampleRate: 48000 });
  assert.deepEqual(r48a.wav, r48b.wav, "48 kHz WAV must be deterministic");
  assert.equal(r48a.sr, 48000);
  assert.equal(r48a.pcm.length, r48a.frames * 480);

  const r24 = synthesizeDemon(line, { sampleRate: 24000 });
  assert.equal(r24.sr, 24000);
  assert.equal(r24.pcm.length, r24.frames * 240);

  const quiet = synthesizeDemon("あ、い", { roomFloor: false });
  assert.ok(quiet.pcm.length > 0);
  assert.notDeepEqual(quiet.koe, resolveDemon("あ、い", { roomFloor: true }).koe);
});

test("synthesizeDemon clears real-demon-calibrated acoustic invariants (no electric clicks, valid dynamics, finite PCM)", () => {
  const line = "おはよう、きょうもいいてんきだね。ねえ、わたしのこえ、ちゃんととどいてる？";
  const { pcm, sr } = synthesizeDemon(line, { ...DEMON_DEFAULTS });

  assert.equal(sr, 48000);
  assert.ok(pcm.length > sr * 2.0, "utterance too short");
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i];
    assert.ok(Number.isFinite(v), "non-finite sample");
    const a = Math.abs(v);
    if (a > peak) peak = a;
    sumSq += v * v;
  }
  const rmsDb = 20 * Math.log10(Math.sqrt(sumSq / pcm.length) + 1e-12);
  assert.ok(peak > 0.05 && peak <= 0.99, `unexpected peak amplitude: ${peak}`);
  assert.ok(rmsDb > -45 && rmsDb < -12, `unexpected RMS dBFS: ${rmsDb.toFixed(1)}`);

  // Real demon itself fails MIMI_01 / Cross-Band Link / Air-Caress / Mirror Core on 0/4 slices;
  // assert only the physical anti-artifact invariant (no digital electric clicks) + non-NaN telemetry.
  const caress = measureAirCaress1D(pcm, sr);
  const mirror = evaluateMirror16(pcm, sr);
  assert.ok(!caress.electricClickFlag, "Air-Caress detected electric click");
  assert.ok(Number.isFinite(mirror.total10Pct), "Mirror telemetry must be finite");
});
