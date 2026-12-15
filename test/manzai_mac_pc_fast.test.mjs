import test from "node:test";
import assert from "node:assert/strict";
import {
  BUNSHIN_CAST_PRESETS,
  resolveBunshinCast,
  computeFastSpeechRatio,
  warpFastPlateau,
  compileKanaToPhaseKoe,
  expandPhaseKoeToArisFrames,
  compileTextForKuda,
  speakKanaViaAstraAris,
  speakManzaiKuda,
  synthManzaiDuoDialogue,
  REAL_WHISPER_CARBON_RESULTS,
} from "../src/index.mjs";

test("Bunshinkyoku Mac & PC cast presets resolve aliases and preserve octave/VTL separation", () => {
  const mac = resolveBunshinCast("mac");
  const maru3 = resolveBunshinCast("maru3");
  const pc = resolveBunshinCast("pc");
  const robo = resolveBunshinCast("robo");
  const mc = resolveBunshinCast("mc");

  assert.equal(mac, BUNSHIN_CAST_PRESETS.maru3);
  assert.equal(maru3.baseF0, 246.0);
  assert.equal(maru3.formantScale, 1.00);
  assert.equal(pc, BUNSHIN_CAST_PRESETS.robo);
  assert.equal(robo.baseF0, 162.0);
  assert.equal(robo.formantScale, 0.92);
  assert.equal(mc.baseF0, 238.0);
  assert.ok(mac.baseF0 - pc.baseF0 >= 80.0, "Mac and PC must keep >= 80 Hz (>7 st) fundamental pitch separation");
});

test("Fast-speech non-linear timing protects consonant VOT/sibilant floors while compressing vowels & pauses", () => {
  const line = "ちょっとまって、さっきからこつこつとけいさんしとんねん！";
  const fastNew = speakKanaViaAstraAris(line, { cast: "pc", tempo: 1.65, fastArticulation: true });
  const fastLegacy = speakKanaViaAstraAris(line, { cast: "pc", tempo: 1.65, fastArticulation: false });
  const normal = speakKanaViaAstraAris(line, { cast: "pc", tempo: 1.0, fastArticulation: true });

  assert.ok(fastNew.durationSec < normal.durationSec * 0.72, "Fast tempo must compress overall utterance duration");
  assert.ok(
    fastNew.durationSec <= fastLegacy.durationSec * 1.01,
    `Fast articulation must NEVER slow down tempo (fastNew=${fastNew.durationSec.toFixed(3)}s vs fastLegacy=${fastLegacy.durationSec.toFixed(3)}s)`
  );
  assert.ok(fastNew.fastRatio > 0.75);

  const sibilantsNew = fastNew.knots.filter((k) => k.kind === "CONSONANT_PHASE" && (k.cWeight ?? 0) >= 0.43);
  const sibilantsLegacy = fastLegacy.knots.filter((k) => k.kind === "CONSONANT_PHASE" && (k.cWeight ?? 0) >= 0.43);
  assert.ok(sibilantsNew.length >= 2);
  for (const s of sibilantsNew) {
    assert.ok(s.tEnd - s.tStart >= 0.0339, `Sibilant/affricate floor must stay >= 34 ms, got ${s.tEnd - s.tStart}`);
  }
  assert.ok(
    sibilantsNew[0].tEnd - sibilantsNew[0].tStart > sibilantsLegacy[0].tEnd - sibilantsLegacy[0].tStart,
    "Non-linear fast timing must protect sibilant duration better than linear scaling"
  );

  const gemNew = fastNew.knots.find((k) => k.kind === "CLOSURE");
  assert.ok(gemNew && (gemNew.tEnd - gemNew.tStart) >= 0.0359, "Geminate `っ` closure must keep >= 36 ms gap");
});

test("Target-plateau Hermite warp eliminates fast-speech vowel formant undershoot and ducks room reverb smear", () => {
  const line = "かきくけこ、さしすせそ、たちつてと！";
  const fastNew = speakKanaViaAstraAris(line, { cast: "mac", tempo: 1.65, fastArticulation: true });
  const fastLegacy = speakKanaViaAstraAris(line, { cast: "mac", tempo: 1.65, fastArticulation: false });

  // Measure mean |F2(t) - targetF2| across the central 40% of every vowel knot
  const meanCoreF2Err = (res) => {
    let errSum = 0.0, count = 0;
    for (const k of res.knots) {
      if (k.kind !== "VOWEL_PHASE") continue;
      const dur = k.tEnd - k.tStart;
      const lo = k.tMid - 0.20 * dur;
      const hi = k.tMid + 0.20 * dur;
      for (let f = 0; f < res.frames.length; f++) {
        const t = (f + 0.5) * 0.005;
        if (t >= lo && t <= hi) {
          errSum += Math.abs(res.frames[f].f2 - k.f2);
          count++;
        }
      }
    }
    return count > 0 ? errSum / count : 0;
  };

  const errNew = meanCoreF2Err(fastNew);
  const errLegacy = meanCoreF2Err(fastLegacy);
  assert.ok(
    errNew < errLegacy * 0.55,
    `Target-plateau warp must sharply reduce fast-vowel F2 undershoot (new=${errNew.toFixed(1)} Hz vs legacy=${errLegacy.toFixed(1)} Hz)`
  );

  // Room reverb ducking check + low-F0 chest anti-mud lift on PC
  const pcFast = speakKanaViaAstraAris(line, { cast: "pc", tempo: 1.60, fastArticulation: true });
  assert.ok(pcFast.effectiveSpaciousness < BUNSHIN_CAST_PRESETS.robo.spaciousness * 0.5, "Fast speech must duck room spaciousness");
  assert.ok(pcFast.effectiveBrightness > BUNSHIN_CAST_PRESETS.robo.brightness + 0.08, "Low-F0 PC fast speech must gain anti-mud brightness");
  assert.equal(computeFastSpeechRatio(0.118, true), 0.0);
  assert.equal(warpFastPlateau(0.37, 0.0, true, true), 0.37);
});

test("Mac & PC both pass No Gate, No Spool (PASS_SOBER_CLEAN) from 1.0x normal up to 1.70x machine-gun manzai", () => {
  const lines = [
    ["mac", "おこるでしかし！なにいうとんねん、さっきごうごしてたやんか！"],
    ["pc", "あんたねえ、ちいさなことからこつこつと、にひゃくごじゅうろくきろできろくしてんねん！"],
    ["mc", "それでは、はいしんのまっくとぴーしー、まんざいスタートです！"],
  ];
  for (const [cast, text] of lines) {
    for (const tempo of [1.0, 1.35, 1.55, 1.70]) {
      const res = speakKanaViaAstraAris(text, { cast, tempo });
      assert.equal(
        res.audit?.verdict,
        "PASS_SOBER_CLEAN",
        `Cast ${cast} @ ${tempo}x failed gate: ${JSON.stringify(res.audit)}`
      );
    }
  }
});

test("synthManzaiDuoDialogue renders rapid kuigimi (-95ms) Mac & PC banter cleanly without clipping", () => {
  const duo = synthManzaiDuoDialogue([
    { cast: "mac", tempo: 1.40, text: "わしのさんじゅうごびりおんは、ひかりよりはやいんやぞ！" },
    { cast: "pc", tempo: 1.50, gapMs: -95, text: "ちょっとまってください、さっきキャッシュあふれてとまってましたやん！" },
    { cast: "mac", tempo: 1.60, gapMs: -110, text: "やかましいわ、あれはげいじゅつてきなまや！" },
  ]);
  assert.equal(duo.turns.length, 3);
  assert.ok(duo.turns[1].startSec < duo.turns[0].endSec, "Negative gapMs must produce kuigimi turn overlap");
  let peak = 0;
  for (let i = 0; i < duo.samples.length; i++) {
    assert.ok(Number.isFinite(duo.samples[i]));
    if (Math.abs(duo.samples[i]) > peak) peak = Math.abs(duo.samples[i]);
  }
  assert.ok(peak > 0.25 && peak <= 0.921, `Expected safe normalized peak, got ${peak}`);
  for (const t of duo.turns) {
    assert.equal(t.audit?.verdict, "PASS_SOBER_CLEAN");
  }
});

test("Anti-Goodhart fast-speech falsifier: 6-cycle short-vowel audit still catches breath leak and pharyngeal boom", async () => {
  const { synthAris22Pole2ZeroDecoder, measureHarukoSobrietyAndGap } = await import("../src/index.mjs");
  const sr = 24000;
  for (const f0 of [254.0, 158.0]) {
    const breathyFast = synthAris22Pole2ZeroDecoder(
      Array.from({ length: 18 }, () => ({
        f0, voiced: 1.0, rd: 1.65, f1: 740, f2: 1320, f3: 2880, noiseGain: 1.8, nasalGate: 0.0,
      })),
      { sr, hop: 120 }
    );
    const leakRep = measureHarukoSobrietyAndGap(breathyFast, sr, f0, {
      centerSec: 0.045,
      vowelDurSec: 0.052,
      referenceVowel: { f0, rd: 1.65, f1: 740, f2: 1320, f3: 2880 },
    });
    assert.equal(leakRep.gap.mid_2k_4k.nCycles, 6);
    assert.equal(leakRep.gates.gapMidGate, false, "6-cycle fast audit must reject breath-polluted 2-4 kHz valleys");
    assert.notEqual(leakRep.verdict, "PASS_SOBER_CLEAN");
  }
});


test("Physical 4-branch Kelly-Lochbaum Kuda renders distinct, intelligible Mac (244Hz/0.96x) & PC (162Hz/0.87x) with ⟪単語⟫ + English function G2P", () => {
  const line = "MacとPCが get_user_id と encodeWav16Bit を超早口で呼ぶ！";
  const compiled = compileTextForKuda(line);
  assert.ok(compiled.kudaText.includes("⟪マック⟫"), `kudaText=${compiled.kudaText}`);
  assert.ok(compiled.kudaText.includes("⟪ゲット/ユーザー/アイディー⟫"), `kudaText=${compiled.kudaText}`);
  assert.ok(compiled.kudaText.includes("⟪エンコード/ワブ/シックスティーン/ビット⟫"), `kudaText=${compiled.kudaText}`);

  const mac100 = speakManzaiKuda(line, { cast: "mac", tempo: 1.00 });
  const mac185 = speakManzaiKuda(line, { cast: "mac", tempo: 1.85 });
  const pc132 = speakManzaiKuda(line, { cast: "pc", tempo: 1.32 });

  assert.equal(mac100.preset, "manzai_mac");
  assert.equal(pc132.preset, "manzai_pc");
  assert.ok(mac185.durationSec < mac100.durationSec * 0.65, "1.85x Ultra-Hayakuchi must physically compress Kuda duration");
  assert.notDeepEqual(mac100.samples.slice(0, 2000), pc132.samples.slice(0, 2000));
  assert.equal(REAL_WHISPER_CARBON_RESULTS.length, 48);
});
