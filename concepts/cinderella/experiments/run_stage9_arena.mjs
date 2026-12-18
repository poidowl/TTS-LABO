#!/usr/bin/env node
/**
 * concepts/cinderella/experiments/run_stage9_arena.mjs
 *
 * Cinderella Round 9 ("Grand Unified 52-Byte Arena: KOE1 vs Hanabi/Husky V8 vs Neon FS01 v7.0")
 *
 * Fair, zero-human-bias, first-principles head-to-head benchmark across all 3 repository
 * 52-byte/10ms (41.6 kbps) speech architecture lineages on identical Japanese inputs:
 *
 *   1. Suite 9A — Multi-Sentence 12-Pipeline TTS Arena (9-Check Unified Gate + Glassbox Ear v0.8)
 *   2. Suite 9B — Fast-Speech 1.35x Manzai Pace Stress Test (~102 ms/mora)
 *   3. Suite 9C — Controlled Same-Waveform 52-Byte Codec Bottleneck Showdown (KOE1 vs FS01)
 *      on High Female (286 Hz, VTL 0.96) vs Low Manzai Baritone (124 Hz, VTL 1.38).
 *
 * Zero audio files written to disk. Zero external dependencies.
 */

import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

import { renderHanabi } from "../../hanabi/hanabi_renderer.mjs";
import { renderHuskyV3 } from "../../hanabi/husky_v3.mjs";
import { encodeWavToKoe } from "../../koe-script/src/koe_codec.mjs";
import { synthesizeDemonFs01 } from "../../../neon/demon/demon_fs01_resolver.mjs";
import { decodeFs01, encodeFs01 } from "../../../neon/fs01/fs01_codec.mjs";
import { synthBioReference } from "../../../src/bio_ref.mjs";
import { auditWaveformSparksAndSobriety } from "../../../src/core_blindspots.mjs";
import { synthCarbonKoe } from "../../../src/engines/carbon_koe.mjs";
import { HARUKO_PRESETS, HARUKO_SR, synthHaruko } from "../../../src/engines/haruko.mjs";
import { SOLO02_SR, synthSolo02 } from "../../../src/engines/solo02.mjs";
import { applyTsuyaVoiceKoeShader, encodeKaruiToKoe } from "../../../src/neon_clear_koe.mjs";
import { evaluateCinderellaGate } from "../../../src/unified_gate.mjs";
import { applyColloquialPhonologyKoe } from "../ear/colloquial_koe.mjs";
import { renderKoeElasticSynergy48k, warpKoePhoneticElastic } from "../ear/elastic_koe.mjs";
import { WORK_SR, inspectPair, inspectSingle, loadTo48kMono } from "../ear/glassbox_ear.mjs";
import { coupleParsevalGlottalSilk48k, renderKoeSynergy48k } from "../ear/silk_coupler.mjs";

const __filename = fileURLToPath(import.meta.url);

export const ARENA_SENTENCES = Object.freeze([
  "ちょっときいて、あさひがしずかにうみをてらす。",
  "しずかにすこしずつちかづく。",
  "ほんまにそれでええの？もういっかいやってみよか。",
]);

function buildKaruiColloquialKoe(text, speedScale = 1.0) {
  const raw = applyTsuyaVoiceKoeShader(encodeKaruiToKoe(text).koeBytes);
  const warped = speedScale === 1.0 ? raw : warpKoePhoneticElastic(raw, { speedScale }).koeBytes;
  return applyColloquialPhonologyKoe(warped, { speedScale });
}

function summarizePipeline(id, codec, runFn, sentences) {
  const t0 = performance.now();
  const perSentence = sentences.map((s) => {
    const out = runFn(s);
    const s48 = Float32Array.from(loadTo48kMono({ samples: out.samples, sr: out.sr }));
    const gate = evaluateCinderellaGate(s48, WORK_SR);
    const gb = gate.raw.cinderella;
    const wave = auditWaveformSparksAndSobriety(s48, WORK_SR);
    return { gate, gb, wave, frameBytes: out.frameBytes ?? 0 };
  });
  const elapsedMs = Number((performance.now() - t0).toFixed(1));
  const avg = (fn, digits = 3) =>
    Number((perSentence.reduce((a, r) => a + fn(r), 0) / perSentence.length).toFixed(digits));

  const failedUnion = [...new Set(perSentence.flatMap((r) => r.gate.failedIds))];
  const noticedUnion = [...new Set(perSentence.flatMap((r) => r.gate.observations.cinderella.noticedKinds))];
  const riskUnion = [...new Set(perSentence.flatMap((r) => r.gate.observations.cinderella.riskKinds))];
  const fullGatePasses = perSentence.filter((r) => r.gate.passed).length;

  return {
    id,
    codec,
    frameBytes: perSentence[0].frameBytes,
    elapsedMs,
    fullGatePassSentences: `${fullGatePasses}/${sentences.length}`,
    avgGateChecksPassed: avg((r) => r.gate.passedCount, 2),
    cinderellaCleanSentences: `${perSentence.filter((r) => r.gate.observations.cinderella.noticedKinds.length === 0 && r.gate.observations.cinderella.riskKinds.length === 0).length}/${sentences.length}`,
    kawaiiSilkSentences: `${perSentence.filter((r) => r.gate.observations.cinderella.kawaiiSilkFused).length}/${sentences.length}`,
    medianD: avg((r) => r.gb.models.dModel.medianD || 0, 3),
    f0HalfCorr: avg((r) => r.gb.models.modulationModel.f0HalfCorr, 3),
    fastlRoughness: avg((r) => r.gb.models.modulationModel.fastlRoughness, 4),
    meanWarble: avg((r) => r.gb.models.surpriseModel.meanWarble, 4),
    syllabicModDepth: avg((r) => r.gb.models.prosodyModel?.syllabicModDepth ?? 0, 4),
    cvSpectralFluxDb: avg((r) => r.gb.models.landmarkModel.cvSpectralFluxDb, 3),
    sobrietyPct: avg((r) => r.gate.raw.sobriety.sobrietyScorePct, 1),
    axes10Pct: avg((r) => r.gate.raw.mirror.total10Pct, 1),
    flightSvd90: avg((r) => r.gate.observations.flightTractSvd90, 2),
    mimiViolations: perSentence.reduce((a, r) => a + r.gate.raw.mimi.rules.SOLO.count, 0),
    clickCount: perSentence.reduce((a, r) => a + r.wave.clickCount, 0),
    hop100SparkRatio: avg((r) => r.wave.hop100SparkRatio, 2),
    failedGateIds: failedUnion,
    noticedKinds: noticedUnion,
    riskKinds: riskUnion,
  };
}

export function runStage9Arena(sentences = ARENA_SENTENCES) {
  const contenders = [
    {
      id: "core_karui_synergy",
      codec: "KOE1_v2_52B",
      run: (t) => {
        const koe = buildKaruiColloquialKoe(t, 1.0);
        const r = renderKoeElasticSynergy48k(koe, { speedScale: 1.0, seed: 108 });
        return { samples: r.pcm, sr: r.sr, frameBytes: 52 };
      },
    },
    {
      id: "core_carbon_synergy",
      codec: "KOE1_v1_52B",
      run: (t) => {
        const base = synthCarbonKoe(t, { frontend: "kusanagi", seed: 42 });
        const samples = coupleParsevalGlottalSilk48k(base.samples, {
          sr: base.sr,
          targetVoicedAirRatio: 0.0125,
        });
        return { samples, sr: base.sr, frameBytes: 52 };
      },
    },
    {
      id: "hanabi_gt2_hitotsubu",
      codec: "KOE1_v2_52B",
      run: (t) => {
        const koe = buildKaruiColloquialKoe(t, 1.0);
        const r = renderHanabi(koe, "hitotsubu");
        return { samples: r.samples, sr: r.sr, frameBytes: 52 };
      },
    },
    {
      id: "hanabi_gt2_shakudama",
      codec: "KOE1_v2_52B",
      run: (t) => {
        const koe = buildKaruiColloquialKoe(t, 1.0);
        const r = renderHanabi(koe, "shakudama");
        return { samples: r.samples, sr: r.sr, frameBytes: 52 };
      },
    },
    {
      id: "husky_v8_karui",
      codec: "KOE1_v2_52B",
      run: (t) => {
        const koe = buildKaruiColloquialKoe(t, 1.0);
        const r = renderHuskyV3(koe, "v8_fusion");
        return { samples: r.samples, sr: r.sr, frameBytes: 52 };
      },
    },
    {
      id: "solo02_native_wasm",
      codec: "KOE1_v1_52B",
      run: (t) => {
        const r = synthSolo02(t);
        return { samples: r.samples, sr: SOLO02_SR, frameBytes: 52 };
      },
    },
    {
      id: "solo02_core_synergy",
      codec: "KOE1_v1_52B",
      run: (t) => {
        const koe = applyColloquialPhonologyKoe(synthSolo02(t).koe, { speedScale: 1.0 });
        const r = renderKoeElasticSynergy48k(koe, { speedScale: 1.0, seed: 108 });
        return { samples: r.pcm, sr: r.sr, frameBytes: 52 };
      },
    },
    {
      id: "solo02_hanabi_hitotsubu",
      codec: "KOE1_v1_52B",
      run: (t) => {
        const r = renderHanabi(synthSolo02(t).koe, "hitotsubu");
        return { samples: r.samples, sr: r.sr, frameBytes: 52 };
      },
    },
    {
      id: "solo02_husky_v8",
      codec: "KOE1_v1_52B",
      run: (t) => {
        const r = renderHuskyV3(synthSolo02(t).koe, "v8_fusion");
        return { samples: r.samples, sr: r.sr, frameBytes: 52 };
      },
    },
    {
      id: "neon_demon_fs01_girl",
      codec: "FS01_v7_52B",
      run: (t) => {
        const r = synthesizeDemonFs01(t, { voice: "girl", pitch: 292.0, seed: 20260418 });
        return { samples: r.pcm, sr: r.sr, frameBytes: 52 };
      },
    },
    {
      id: "neon_demon_fs01_boy",
      codec: "FS01_v7_52B",
      run: (t) => {
        const r = synthesizeDemonFs01(t, { voice: "boy", pitch: 162.0, seed: 20260418 });
        return { samples: r.pcm, sr: r.sr, frameBytes: 52 };
      },
    },
    {
      id: "haruko_ref_48k",
      codec: "DIRECT_48K_PCM",
      run: (t) => {
        const r = synthHaruko(t, { ...HARUKO_PRESETS.haruko, seed: 42 });
        return { samples: r.samples || r.pcm || r, sr: HARUKO_SR, frameBytes: 0 };
      },
    },
  ];

  const suite9A_ttsArena = contenders.map((c) => summarizePipeline(c.id, c.codec, c.run, sentences));

  const fastPhrase = [sentences[0]];
  const fastContenders = [
    {
      id: "core_karui_135x",
      codec: "KOE1_v2_52B",
      run: (t) => {
        const koe = buildKaruiColloquialKoe(t, 1.35);
        const r = renderKoeElasticSynergy48k(koe, { speedScale: 1.0, seed: 108 });
        return { samples: r.pcm, sr: r.sr, frameBytes: 52 };
      },
    },
    {
      id: "husky_v8_135x",
      codec: "KOE1_v2_52B",
      run: (t) => {
        const koe = buildKaruiColloquialKoe(t, 1.35);
        const r = renderHuskyV3(koe, "v8_fusion");
        return { samples: r.samples, sr: r.sr, frameBytes: 52 };
      },
    },
    {
      id: "hanabi_shakudama_135x",
      codec: "KOE1_v2_52B",
      run: (t) => {
        const koe = buildKaruiColloquialKoe(t, 1.35);
        const r = renderHanabi(koe, "shakudama");
        return { samples: r.samples, sr: r.sr, frameBytes: 52 };
      },
    },
    {
      id: "solo02_core_135x",
      codec: "KOE1_v1_52B",
      run: (t) => {
        const koe = applyColloquialPhonologyKoe(synthSolo02(t, { rate: 1.35 }).koe, { speedScale: 1.35 });
        const r = renderKoeElasticSynergy48k(koe, { speedScale: 1.0, seed: 108 });
        return { samples: r.pcm, sr: r.sr, frameBytes: 52 };
      },
    },
    {
      id: "solo02_husky_v8_135x",
      codec: "KOE1_v1_52B",
      run: (t) => {
        const r = renderHuskyV3(synthSolo02(t, { rate: 1.35 }).koe, "v8_fusion");
        return { samples: r.samples, sr: r.sr, frameBytes: 52 };
      },
    },
    {
      id: "neon_fs01_girl_135x",
      codec: "FS01_v7_52B",
      run: (t) => {
        const r = synthesizeDemonFs01(t, { voice: "girl", pitch: 292.0, mora: 102, seed: 20260418 });
        return { samples: r.pcm, sr: r.sr, frameBytes: 52 };
      },
    },
    {
      id: "neon_fs01_boy_135x",
      codec: "FS01_v7_52B",
      run: (t) => {
        const r = synthesizeDemonFs01(t, { voice: "boy", pitch: 162.0, mora: 102, seed: 20260418 });
        return { samples: r.pcm, sr: r.sr, frameBytes: 52 };
      },
    },
  ];
  const suite9B_fastManzai135x = fastContenders.map((c) => summarizePipeline(c.id, c.codec, c.run, fastPhrase));

  const codecPhrase = "あさひがしずかにうみをてらす。";
  const pcmHigh = synthBioReference(codecPhrase, { preset: "female_ideal", sr: 48000, seed: 2026 }).samples;
  const pcmLow124 = synthBioReference(codecPhrase, { preset: "male_chest", sr: 48000, seed: 2026 }).samples;

  function benchmarkCodecRoundTrip(label, refPcm48k) {
    const refGb = inspectSingle({ samples: refPcm48k, sr: 48000 });

    const tKoe0 = performance.now();
    const koeBytes = encodeWavToKoe(refPcm48k, 48000);
    const decKoeSynergy = renderKoeSynergy48k(koeBytes, {
      seed: 108,
      caressPolish: 0.0,
      targetVoicedAirRatio: 0.0125,
    }).pcm;
    const koeMs = Number((performance.now() - tKoe0).toFixed(1));

    const tHan0 = performance.now();
    const decKoeHanabi = renderHanabi(koeBytes, "hitotsubu").samples;
    const hanMs = Number((performance.now() - tHan0).toFixed(1));

    const tHusky0 = performance.now();
    const decKoeHusky = renderHuskyV3(koeBytes, "v8_fusion").samples;
    const huskyMs = Number((performance.now() - tHusky0).toFixed(1));

    const tFs0 = performance.now();
    const fs01StdBytes = encodeFs01(refPcm48k, { perceptualWeight: false });
    const decFs01Std = decodeFs01(fs01StdBytes, { seed: 108 });
    const fs01StdMs = Number((performance.now() - tFs0).toFixed(1));

    const tFsP0 = performance.now();
    const fs01PerceptBytes = encodeFs01(refPcm48k, { perceptualWeight: true });
    const decFs01Percept = decodeFs01(fs01PerceptBytes, { seed: 108 });
    const fs01PerceptMs = Number((performance.now() - tFsP0).toFixed(1));

    const evalCand = (name, bytesLen, ms, candPcm) => {
      const pair = inspectPair({ samples: refPcm48k, sr: 48000 }, { samples: candPcm, sr: 48000 });
      const gate = evaluateCinderellaGate(candPcm, 48000);
      return {
        codec: name,
        payloadBytes: bytesLen,
        bytesPer10msFrame: 52,
        roundTripMs: ms,
        gatePassedChecks: `${gate.passedCount}/${gate.totalChecks}`,
        cinderellaTier: gate.observations.cinderella.tier,
        deltaFormantErb: pair.summary.deltaFormantErb,
        landmarkRetention: pair.summary.landmarkRetentionRatio,
        f0HalfCorr: gate.observations.cinderella.f0HalfCorr,
        sobrietyPct: gate.raw.sobriety.sobrietyScorePct,
        meanWarble: gate.observations.cinderella.meanWarble,
        pairNoticed: [...new Set(pair.likely_noticed.map((x) => x.kind))],
        failedGateIds: gate.failedIds,
      };
    };

    return {
      register: label,
      refDurationSec: Number((refPcm48k.length / 48000).toFixed(2)),
      refWarble: Number(refGb.models.surpriseModel.meanWarble.toFixed(4)),
      candidates: [
        evalCand("KOE1_52B -> Core_Synergy48k", koeBytes.byteLength, koeMs, decKoeSynergy),
        evalCand("KOE1_52B -> Hanabi_Hitotsubu48k", koeBytes.byteLength, hanMs, decKoeHanabi),
        evalCand("KOE1_52B -> Husky_V8_48k", koeBytes.byteLength, huskyMs, decKoeHusky),
        evalCand("FS01_52B_Greedy -> decodeFs01", fs01StdBytes.byteLength, fs01StdMs, decFs01Std),
        evalCand("FS01_52B_Percept -> decodeFs01", fs01PerceptBytes.byteLength, fs01PerceptMs, decFs01Percept),
      ],
    };
  }

  const suite9C_codecBottleneckShowdown = [
    benchmarkCodecRoundTrip("high_register_female_286hz", pcmHigh),
    benchmarkCodecRoundTrip("low_register_manzai_baritone_124hz", pcmLow124),
  ];

  return {
    stage: "Round 9 Grand Unified 52-Byte Arena (KOE1 Core / Solo02 / Hanabi / Husky V8 vs Neon FS01 v7.0)",
    suite9A_ttsArena,
    suite9B_fastManzai135x,
    suite9C_codecBottleneckShowdown,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  console.log(JSON.stringify(runStage9Arena(), null, 2));
}
