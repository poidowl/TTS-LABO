#!/usr/bin/env node
/**
 * concepts/cinderella/experiments/audit_all_engines.mjs — Complete 13-Pipeline Blind Perceptual X-Ray Map (`core`)
 *
 * Audits all 10 baseline zero-dependency synthesis & KOE1 pipelines PLUS the 3 `core` Round-5
 * synergy/cured pipelines across a 3-sentence phonetically balanced Japanese benchmark:
 *   1..10. Baseline pipelines (`haruko`, `carbon_koe`, `hikkoshi`, `chimera01`, `kuda`,
 *          `hitofude`, `karui`, `solo02`, `neon_tsuya_24k`, `neon_tsuya_carbon48k`)
 *   11. `tsuya_synergy_48k`   (52B Tsuya KOE1 -> 48 kHz Carbon + LR4 Parseval H1 Silk Coupler)
 *   12. `carbon_synergy_48k`  (52B CarbonKoe KOE1 -> 48 kHz Carbon + LR4 Parseval H1 Silk Coupler)
 *   13. `kuda_astra_silk`     (44-section Kelly-Lochbaum waveguide with oralGlideMs=36 warble cure)
 *
 * Zero audio files written to disk. Zero external dependencies.
 */

import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { measureAirCaress1D } from "../../../src/air_caress.mjs";
import { renderKoeCarbon, synthCarbonKoe } from "../../../src/engines/carbon_koe.mjs";
import { synthChimera01 } from "../../../src/engines/chimera01.mjs";
import { HARUKO_PRESETS, HARUKO_SR, synthHaruko } from "../../../src/engines/haruko.mjs";
import {
  PRESETS as HIKKOSHI_PRESETS,
  SR as HIKKOSHI_SR,
  synthesize as synthHikkoshi,
} from "../../../src/engines/hikkoshi.mjs";
import {
  PRESETS as HITOFUDE_PRESETS,
  SR as HITOFUDE_SR,
  makeHitofude,
} from "../../../src/engines/hitofude.mjs";
import { KARUI_PRESETS, KARUI_SR, synthKarui } from "../../../src/engines/karui.mjs";
import { KUDA_PRESETS, SR as KUDA_SR, synthKuda } from "../../../src/engines/kuda.mjs";
import { SOLO02_SR, synthSolo02 } from "../../../src/engines/solo02.mjs";
import {
  applyTsuyaVoiceKoeShader,
  encodeKaruiToKoe,
  renderKoeToWav,
} from "../../../src/neon_clear_koe.mjs";
import { WORK_SR, inspectSingle, loadTo48kMono } from "../ear/glassbox_ear.mjs";
import { coupleParsevalGlottalSilk48k, renderKoeSynergy48k } from "../ear/silk_coupler.mjs";

const __filename = fileURLToPath(import.meta.url);

export const BENCHMARK_SENTENCES = Object.freeze([
  "あのね、ちょっときいて？せんせいは、にゅーすをみていました。",
  "あさひがしずかにうみをてらす。",
  "ほんまにそれでええの？もういっかいやってみよか。",
]);

function normalizeEngineOut(res, fallbackSr = 24000) {
  if (res instanceof Float32Array || res instanceof Float64Array) {
    return { samples: res, sr: fallbackSr };
  }
  if (res && res.samples) return { samples: res.samples, sr: res.sr || res.sampleRate || fallbackSr };
  if (res && res.pcm) return { samples: res.pcm, sr: res.sr || res.sampleRate || fallbackSr };
  if (res && res.koeBytes) {
    const r = renderKoeCarbon(res.koeBytes, { seed: 108 });
    return { samples: r.pcm, sr: r.sr };
  }
  throw new Error(`Unsupported engine output shape: ${Object.keys(res || {})}`);
}

export function auditAllEngines(sentences = BENCHMARK_SENTENCES) {
  const pipelines = [
    {
      id: "haruko",
      family: "48k_additive_glottal",
      run: (t) => normalizeEngineOut(synthHaruko(t, { ...HARUKO_PRESETS.haruko, seed: 42 }), HARUKO_SR),
    },
    {
      id: "carbon_koe",
      family: "48k_koe1_silk_ring",
      run: (t) => normalizeEngineOut(synthCarbonKoe(t, { frontend: "kusanagi", seed: 42 }), 48000),
    },
    {
      id: "hikkoshi",
      family: "physical_waveguide_lf",
      run: (t) =>
        normalizeEngineOut(
          synthHikkoshi(t, { ...(HIKKOSHI_PRESETS?.default || Object.values(HIKKOSHI_PRESETS || {})[0] || {}) }),
          HIKKOSHI_SR
        ),
    },
    {
      id: "chimera01",
      family: "hybrid_breathy_tract",
      run: (t) => normalizeEngineOut(synthChimera01(t, { seed: 42 }), 24000),
    },
    {
      id: "kuda",
      family: "44_tube_kelly_lochbaum",
      run: (t) =>
        normalizeEngineOut(
          synthKuda(t, { ...(KUDA_PRESETS?.kawaii || Object.values(KUDA_PRESETS || {})[0] || {}), seed: 42 }),
          KUDA_SR
        ),
    },
    {
      id: "hitofude",
      family: "24k_single_wire_5pole",
      run: (t) =>
        normalizeEngineOut(
          makeHitofude(t, { ...(HITOFUDE_PRESETS.toiki || Object.values(HITOFUDE_PRESETS)[0]), seed: 42 }),
          HITOFUDE_SR
        ),
    },
    {
      id: "karui",
      family: "24k_light_oscillator",
      run: (t) =>
        normalizeEngineOut(
          synthKarui(t, { ...(KARUI_PRESETS?.default || Object.values(KARUI_PRESETS || {})[0] || {}), seed: 42 }),
          KARUI_SR
        ),
    },
    {
      id: "solo02",
      family: "discrete_frame_baseline",
      run: (t) => normalizeEngineOut(synthSolo02(t), SOLO02_SR),
    },
    {
      id: "neon_tsuya_24k",
      family: "koe1_tsuya_neon_renderer",
      run: (t) => {
        const koe = applyTsuyaVoiceKoeShader(encodeKaruiToKoe(t).koeBytes);
        return normalizeEngineOut(renderKoeToWav(koe), 24000);
      },
    },
    {
      id: "neon_tsuya_carbon48k",
      family: "koe1_tsuya_carbon_renderer",
      run: (t) => {
        const koe = applyTsuyaVoiceKoeShader(encodeKaruiToKoe(t).koeBytes);
        return normalizeEngineOut(renderKoeCarbon(koe, { seed: 108 }), 48000);
      },
    },
    {
      id: "tsuya_synergy_48k",
      family: "core_52b_koe1_lr4_parseval_synergy",
      run: (t) => {
        const koe = applyTsuyaVoiceKoeShader(encodeKaruiToKoe(t).koeBytes);
        return normalizeEngineOut(renderKoeSynergy48k(koe, { seed: 108, targetVoicedAirRatio: 0.0125 }), 48000);
      },
    },
    {
      id: "carbon_synergy_48k",
      family: "core_52b_koe1_lr4_parseval_synergy",
      run: (t) => {
        const base = synthCarbonKoe(t, { frontend: "kusanagi", seed: 42 });
        return {
          samples: coupleParsevalGlottalSilk48k(base.samples, { sr: base.sr, targetVoicedAirRatio: 0.0125 }),
          sr: base.sr,
        };
      },
    },
    {
      id: "kuda_astra_silk",
      family: "core_44_tube_glide36_cured",
      run: (t) => normalizeEngineOut(synthKuda(t, { ...KUDA_PRESETS.astra_silk, seed: 42 }), KUDA_SR),
    },
  ];

  const matrix = [];
  for (const p of pipelines) {
    const runs = sentences.map((s) => {
      const s48 = loadTo48kMono(p.run(s));
      const gb = inspectSingle({ samples: s48, sr: WORK_SR });
      const ac = measureAirCaress1D(Float32Array.from(s48), WORK_SR);
      return { gb, ac };
    });
    const avg = (fn) => Number((runs.reduce((a, r) => a + fn(r), 0) / runs.length).toFixed(3));
    const sum = (fn) => runs.reduce((a, r) => a + fn(r), 0);
    const noticedKinds = [...new Set(runs.flatMap((r) => r.gb.likely_noticed.map((x) => x.kind)))];
    const riskKinds = [...new Set(runs.flatMap((r) => r.gb.stream_segregation_risk.map((x) => x.kind)))];
    const evidenceKinds = [...new Set(runs.flatMap((r) => r.gb.insufficient_evidence.map((x) => x.kind)))];

    let tier = "PASS_CLEAN_FUSED";
    if (noticedKinds.length > 0 && riskKinds.length > 0) tier = "WARN_DUAL_DEFECT";
    else if (riskKinds.includes("paper_tube_aperiodic_starvation")) tier = "WARN_PAPER_TUBE_STARVED";
    else if (noticedKinds.length > 0) tier = "WARN_VOICED_WARBLE_OR_CUT";
    else if (evidenceKinds.includes("kawaii_silk_husky_candidate")) tier = "PASS_KAWAII_SILK_FUSED";

    matrix.push({
      engine: p.id,
      family: p.family,
      tier,
      medianD: avg((r) => r.gb.models.dModel.medianD || 0),
      airCoreGapDb: avg((r) => r.gb.models.fateModel.airCoreGapDb),
      airStdDb: avg((r) => r.gb.models.fateModel.airStdDb),
      f0HalfCorr: avg((r) => r.gb.models.modulationModel.f0HalfCorr),
      fastlRoughness: avg((r) => r.gb.models.modulationModel.fastlRoughness),
      mucosalSub3kAcc: avg((r) => r.gb.models.modulationModel.mucosalSub3kAccRatio),
      rawAirCaress1DPct: avg((r) => r.ac.caressScorePct),
      barcodeCuts: sum((r) => r.gb.models.turnModel.barcodeSpansMs.length),
      plosiveStopsSavedV2: sum((r) => r.gb.diagnostics.falsified_H2_v1_plosiveStopFalsePositives || 0),
      meanWarble: avg((r) => r.gb.models.surpriseModel.meanWarble),
      noticedKinds,
      riskKinds,
      evidenceKinds,
    });
  }

  return {
    sentenceCount: sentences.length,
    engineCount: matrix.length,
    kawaiiSilkFusedCount: matrix.filter((r) => r.tier === "PASS_KAWAII_SILK_FUSED").length,
    matrix,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const report = auditAllEngines();
  const byId = Object.fromEntries(report.matrix.map((r) => [r.engine, r]));

  // 1. Raw 1D Air-Caress f^3 paradox holds on real repository engines
  assert.ok(
    byId.karui.rawAirCaress1DPct > 70 && byId.karui.riskKinds.includes("paper_tube_aperiodic_starvation"),
    "Paper-tube starved karui receives artificially high raw 1D Air-Caress score"
  );
  assert.ok(
    byId.hikkoshi.rawAirCaress1DPct < 50 && byId.hikkoshi.tier === "PASS_KAWAII_SILK_FUSED",
    "Silk-fused hikkoshi passes Glassbox kawaii silk lock despite low raw 1D Air-Caress"
  );

  // 2. H2-v2 plosive VOT filter saves physical 44-tube waveguide `kuda` from false-positive plosive barcode cuts
  assert.equal(byId.kuda.barcodeCuts, 0);
  assert.ok(byId.kuda.plosiveStopsSavedV2 >= 3);

  // 3. Neon Tsuya KOE1 shader cures `karui` paper-tube starvation on both 24k Neon and 48k Carbon
  assert.equal(byId.neon_tsuya_24k.riskKinds.length, 0);
  assert.equal(byId.neon_tsuya_carbon48k.riskKinds.length, 0);
  assert.ok(byId.neon_tsuya_24k.f0HalfCorr > byId.neon_tsuya_carbon48k.f0HalfCorr);
  assert.ok(byId.neon_tsuya_carbon48k.medianD > byId.neon_tsuya_24k.medianD);

  // 4. Core Round-5 inventions promote all 3 upgraded pipelines cleanly into PASS_KAWAII_SILK_FUSED (5 total!)
  assert.equal(byId.tsuya_synergy_48k.tier, "PASS_KAWAII_SILK_FUSED");
  assert.equal(byId.carbon_synergy_48k.tier, "PASS_KAWAII_SILK_FUSED");
  assert.equal(byId.kuda_astra_silk.tier, "PASS_KAWAII_SILK_FUSED");
  assert.equal(report.kawaiiSilkFusedCount, 5);

  console.log(JSON.stringify(report, null, 2));
}
