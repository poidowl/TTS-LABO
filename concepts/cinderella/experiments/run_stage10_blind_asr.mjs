#!/usr/bin/env node
/**
 * concepts/cinderella/experiments/run_stage10_blind_asr.mjs — Round 10 Empirical Audit (`v1.1.0-core`)
 *
 * Clean-room scientific verification of 100% Blind 1D-Waveform Acoustic-Phonetic ASR (`H23-v1`):
 *   - Suite 10A: Cross-Architecture Head-to-Head (`H23-v0a` Raw Carbon 11-Pole 8k LPC vs `H23-v0c` Narrow-Bin
 *                Cepstral Lifter vs `H23-v1` 4-Band VTL-Adaptive Cochlear Pentagon + Shrinkage-CMN + Hirata Geminate Ratio)
 *                across 12 synthesis engines (`124 Hz` male baritone to `292 Hz` girl, `24 kHz` & `48 kHz`, `1.0x` & `1.35x`).
 *   - Suite 10B: Anti-Goodhart Decoy Takedown (`H20-v0a` unbounded geminate voicing slur `ちょっと->ちょど`,
 *                Neutral-Schwa Single-Resonator Centralization `[ə]`, and Wrong-Text Phoneme Mismatch).
 *   - Suite 10C: Frozen 256-Slot White-Noise Ring Rayleigh Harmonic Variance Diagnosis (`Core_Synergy` vs `Hanabi_GT2`
 *                vs `Husky_V8` on the exact same 52-byte `KOE1` score).
 *
 * Zero external dependencies. Zero audio binaries written to disk.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  textToExpectedPhoneticTokens,
  decodeBlindPhoneticTokens,
  falsifiedBlindAsrVariants,
  computeLevenshteinPhoneticScore,
  evaluateBlindPhoneticAsr,
  synthBioReference,
  synthHaruko,
  synthKarui,
  synthSolo02,
  applyTsuyaVoiceKoeShader,
  encodeKaruiToKoe,
  warpKoePhoneticElastic,
  applyColloquialPhonologyKoe,
  falsifiedColloquialVariants,
  renderKoeElasticSynergy48k,
  renderHanabi,
  renderHuskyV3,
  synthesizeDemonFs01,
  measureVowelSobriety,
} from "../../../src/index.mjs";

export const STAGE10_CORPUS = Object.freeze([
  { id: "S1_PENTAGON", text: "かきくけこ、さしすせそ。" },
  { id: "S2_SOKUON_PHRASE", text: "ちょっときいて、あさひがしずかにうみをてらす。" },
  { id: "S3_HAYAKUCHI_KITTO", text: "なまむぎなまごめなまたまご、きっとうまくいくよ。" },
]);

/**
 * Construct a same-envelope Neutral-Schwa Tube decoy (`F1=500 Hz, F2=1500 Hz, F3=2500 Hz`)
 * that preserves the exact 10 ms amplitude envelope and pitch of a reference waveform while
 * collapsing all 5 Japanese vowels into a centralized neutral schwa `[ə]`.
 */
export function buildNeutralSchwaTubeDecoy(refSamples, sr = 48000, f0Hz = 250.0) {
  const n = refSamples.length;
  const out = new Float32Array(n);
  const hop = Math.max(1, Math.round(0.008 * sr));
  const env = new Float64Array(n);
  let rmsTrack = 0.0;
  const aEnv = 1.0 - Math.exp(-1.0 / hop);
  for (let i = 0; i < n; i++) {
    rmsTrack += aEnv * (refSamples[i] * refSamples[i] - rmsTrack);
    env[i] = Math.sqrt(Math.max(0.0, rmsTrack));
  }

  // Filter a glottal buzz through fixed neutral-tube resonances (500, 1500, 2500 Hz) with zero vowel movement
  const formants = [
    { f: 500.0, bw: 110.0, g: 1.0 },
    { f: 1500.0, bw: 160.0, g: 0.45 },
    { f: 2500.0, bw: 220.0, g: 0.22 },
  ];
  const states = formants.map((fm) => {
    const r = Math.exp((-Math.PI * fm.bw) / sr);
    const a1 = -2.0 * r * Math.cos((2.0 * Math.PI * fm.f) / sr);
    const a2 = r * r;
    return { g: fm.g * (1.0 - r), a1, a2, y1: 0.0, y2: 0.0 };
  });

  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let glottal = 0.0;
    for (let m = 1; m <= 14; m++) {
      if (m * f0Hz >= 0.45 * sr) break;
      glottal += (1.0 / m) * Math.sin(2.0 * Math.PI * m * f0Hz * t);
    }
    let y = 0.0;
    for (const st of states) {
      const v = st.g * glottal - st.a1 * st.y1 - st.a2 * st.y2;
      st.y2 = st.y1;
      st.y1 = v;
      y += v;
    }
    out[i] = y * env[i] * 0.65;
  }
  return out;
}

export function runStage10BlindAsr() {
  const buildKoe = (text, rate = 1.0) => {
    const base = applyTsuyaVoiceKoeShader(encodeKaruiToKoe(text).koeBytes);
    const warped = rate === 1.0 ? base : warpKoePhoneticElastic(base, { speedScale: rate }).koeBytes;
    return applyColloquialPhonologyKoe(warped, { speedScale: rate, colloquialAmount: 1.0 });
  };

  const engines = [
    {
      id: "BioRef_Male_124Hz",
      arch: "LF-Glottal + Baritone Tract (48k)",
      synth: (t) => {
        const r = synthBioReference(t, { preset: "male_chest", sr: 48000 });
        return { samples: r.samples, sr: r.sr };
      },
    },
    {
      id: "BioRef_Female_286Hz",
      arch: "LF-Glottal + Female Tract (48k)",
      synth: (t) => {
        const r = synthBioReference(t, { preset: "female_ideal", sr: 48000 });
        return { samples: r.samples, sr: r.sr };
      },
    },
    {
      id: "Solo02_Wasm_24k",
      arch: "Rust-Wasm Articulatory Tube (24k)",
      synth: (t) => {
        const r = synthSolo02(t);
        return { samples: r.samples, sr: r.sr };
      },
    },
    {
      id: "Karui_Raw_48k",
      arch: "Direct Formant Cascade (48k)",
      synth: (t) => {
        const r = synthKarui(t);
        return { samples: r.samples, sr: r.sr };
      },
    },
    {
      id: "Hanabi_GT2_1.00x",
      arch: "52B KOE1 -> Gammatone GT2 Sky (48k)",
      synth: (t) => {
        const r = renderHanabi(buildKoe(t, 1.0), "hitotsubu");
        return { samples: r.samples, sr: r.sr };
      },
    },
    {
      id: "Hanabi_GT2_1.35x",
      arch: "52B KOE1 Elastic 1.35x -> GT2 (48k)",
      synth: (t) => {
        const r = renderHanabi(buildKoe(t, 1.35), "hitotsubu");
        return { samples: r.samples, sr: r.sr };
      },
    },
    {
      id: "Husky_V8_1.00x",
      arch: "52B KOE1 -> Husky V8 Fusion (48k)",
      synth: (t) => {
        const r = renderHuskyV3(buildKoe(t, 1.0), "v8_fusion");
        return { samples: r.samples, sr: r.sr };
      },
    },
    {
      id: "Husky_V8_1.35x",
      arch: "52B KOE1 Elastic 1.35x -> Husky V8 (48k)",
      synth: (t) => {
        const r = renderHuskyV3(buildKoe(t, 1.35), "v8_fusion");
        return { samples: r.samples, sr: r.sr };
      },
    },
    {
      id: "Haruko_48k",
      arch: "LR8 Crystal-Silk + Multi-Organ (48k)",
      synth: (t) => {
        const r = synthHaruko(t, { preset: "haruko" });
        return { samples: r.samples, sr: r.sr };
      },
    },
    {
      id: "Core_Synergy_48k",
      arch: "52B KOE1 -> 256-Slot Noise-Ring + LR4 Silk",
      synth: (t) => {
        const r = renderKoeElasticSynergy48k(buildKoe(t, 1.0), { speedScale: 1.0, targetVoicedAirRatio: 0.0125 });
        return { samples: r.pcm, sr: r.sr };
      },
    },
    {
      id: "Neon_FS01_Boy_162Hz",
      arch: "52B FS01 v7.0 10-Atom + 12-Res (162 Hz)",
      synth: (t) => {
        const r = synthesizeDemonFs01(t, { voice: "boy", pitch: 162 });
        return { samples: r.pcm, sr: r.sr };
      },
    },
    {
      id: "Neon_FS01_Girl_292Hz",
      arch: "52B FS01 v7.0 10-Atom + 12-Res (292 Hz)",
      synth: (t) => {
        const r = synthesizeDemonFs01(t, { voice: "girl" });
        return { samples: r.pcm, sr: r.sr };
      },
    },
  ];

  // Suite 10A: 12-Engine x 3-Sentence Head-to-Head
  const suite10A = engines.map((eng) => {
    let sumV0a = 0, sumV0c = 0, sumV1 = 0;
    const perSentence = {};
    let s2Detail = null;

    for (const item of STAGE10_CORPUS) {
      const { samples, sr } = eng.synth(item.text);
      const exp = textToExpectedPhoneticTokens(item.text).allTokens;
      const v0a = falsifiedBlindAsrVariants.H23_v0a_rawCarbonLpc(samples, sr);
      const v0c = falsifiedBlindAsrVariants.H23_v0c_fftBinCepstralLifter(samples, sr);
      const v1 = evaluateBlindPhoneticAsr(samples, sr, item.text);

      const sc0a = computeLevenshteinPhoneticScore(exp, v0a.tokens).accuracyPct;
      const sc0c = computeLevenshteinPhoneticScore(exp, v0c.tokens).accuracyPct;
      sumV0a += sc0a;
      sumV0c += sc0c;
      sumV1 += v1.accuracyPct;

      perSentence[item.id] = {
        v0aCarbonLpcPct: sc0a,
        v0cCepstralPct: sc0c,
        v1CochlearCmnPct: v1.accuracyPct,
        v0aSokuonCount: v0a.tokens.filter((x) => x === "Q").length,
        v1SokuonCount: v1.decodedSokuonCount,
        expectedSokuonCount: v1.expectedSokuonCount,
        cochlearVowelSpanDb: v1.cochlearVowelSpanDb,
        pass: v1.pass,
      };
      if (item.id === "S2_SOKUON_PHRASE") {
        s2Detail = {
          v0aPct: sc0a,
          v0aQ: v0a.tokens.filter((x) => x === "Q").length,
          v1Pct: v1.accuracyPct,
          v1Q: v1.decodedSokuonCount,
          medianF0Hz: v1.medianF0Hz,
          vtlScaleEst: v1.vtlScaleEst,
          spanDb: v1.cochlearVowelSpanDb,
          sobrietyPct: measureVowelSobriety(samples, sr).sobrietyScorePct,
        };
      }
    }

    const nSent = STAGE10_CORPUS.length;
    return {
      engine: eng.id,
      architecture: eng.arch,
      meanCarbonV0aPct: Number((sumV0a / nSent).toFixed(2)),
      meanCepstralV0cPct: Number((sumV0c / nSent).toFixed(2)),
      meanCochlearV1Pct: Number((sumV1 / nSent).toFixed(2)),
      gainOverCarbonV0aPct: Number(((sumV1 - sumV0a) / nSent).toFixed(2)),
      s2Detail,
      perSentence,
    };
  });

  // Suite 10B: Anti-Goodhart Decoy Takedown
  const s2Text = STAGE10_CORPUS[1].text;
  const baseS2Koe = applyTsuyaVoiceKoeShader(encodeKaruiToKoe(s2Text).koeBytes);
  const cleanHanabi = renderHanabi(applyColloquialPhonologyKoe(baseS2Koe), "hitotsubu");

  const chodoCore = renderKoeElasticSynergy48k(
    falsifiedColloquialVariants.H20_v0a_unboundedGeminateVoicing(baseS2Koe),
    { speedScale: 1.0, targetVoicedAirRatio: 0.0125 }
  );
  const schwaTubePcm = buildNeutralSchwaTubeDecoy(cleanHanabi.samples, cleanHanabi.sr, 255.0);

  const suite10B = {
    cleanReference: evaluateBlindPhoneticAsr(cleanHanabi.samples, cleanHanabi.sr, s2Text),
    decoyUnboundedGeminateChodo: evaluateBlindPhoneticAsr(chodoCore.pcm, chodoCore.sr, s2Text),
    decoyNeutralSchwaTube: evaluateBlindPhoneticAsr(schwaTubePcm, cleanHanabi.sr, s2Text),
    decoyWrongTextMismatch: evaluateBlindPhoneticAsr(
      cleanHanabi.samples,
      cleanHanabi.sr,
      "ぱぴぷぺぽ、たちつてと、なにぬねの。"
    ),
  };

  // Suite 10C: Same-KOE1 Renderer Trade-Off (Deterministic Harmonics vs Frozen 256-Slot Noise-Ring Rayleigh Lottery)
  const sameKoe = buildKoe(s2Text, 1.0);
  const rHanabi = renderHanabi(sameKoe, "hitotsubu");
  const rHusky = renderHuskyV3(sameKoe, "v8_fusion");
  const rCoreA = renderKoeElasticSynergy48k(sameKoe, { seed: 101, speedScale: 1.0, targetVoicedAirRatio: 0.0125 });
  const rCoreB = renderKoeElasticSynergy48k(sameKoe, { seed: 777, speedScale: 1.0, targetVoicedAirRatio: 0.0125 });

  const suite10C = {
    hanabiDeterministicHarmonics: {
      blindAsrPct: evaluateBlindPhoneticAsr(rHanabi.samples, rHanabi.sr, s2Text).accuracyPct,
      vowelSobrietyPct: measureVowelSobriety(rHanabi.samples, rHanabi.sr).sobrietyScorePct,
    },
    huskyV8DeterministicHarmonics: {
      blindAsrPct: evaluateBlindPhoneticAsr(rHusky.samples, rHusky.sr, s2Text).accuracyPct,
      vowelSobrietyPct: measureVowelSobriety(rHusky.samples, rHusky.sr).sobrietyScorePct,
    },
    coreNoiseRingSeed101: {
      blindAsrPct: evaluateBlindPhoneticAsr(rCoreA.pcm, rCoreA.sr, s2Text).accuracyPct,
      vowelSobrietyPct: measureVowelSobriety(rCoreA.pcm, rCoreA.sr).sobrietyScorePct,
    },
    coreNoiseRingSeed777: {
      blindAsrPct: evaluateBlindPhoneticAsr(rCoreB.pcm, rCoreB.sr, s2Text).accuracyPct,
      vowelSobrietyPct: measureVowelSobriety(rCoreB.pcm, rCoreB.sr).sobrietyScorePct,
    },
  };

  return { suite10A, suite10B, suite10C };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rep = runStage10BlindAsr();
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(rep, null, 2));
    process.exit(0);
  }
  console.log("=== Stage 10A: 1D-Waveform Blind Phoneme ASR — Carbon Raw LPC (H23-v0a) vs Cochlear-CMN (H23-v1) ===");
  for (const row of rep.suite10A) {
    console.log(
      `${row.engine.padEnd(22)} | CarbonV0a=${String(row.meanCarbonV0aPct).padStart(5)}% (S2 Q=${row.s2Detail.v0aQ}/1) | CepsV0c=${String(row.meanCepstralV0cPct).padStart(5)}% | H23-v1=${String(row.meanCochlearV1Pct).padStart(5)}% (S2=${row.s2Detail.v1Pct}%, Q=${row.s2Detail.v1Q}/1, span=${row.s2Detail.spanDb}dB, Δ=${row.gainOverCarbonV0aPct >= 0 ? "+" : ""}${row.gainOverCarbonV0aPct}%)`
    );
  }
  console.log("\n=== Stage 10B: Anti-Goodhart Decoy Takedown ===");
  for (const [k, v] of Object.entries(rep.suite10B)) {
    console.log(
      `${k.padEnd(30)} | pass=${String(v.pass).padEnd(5)} | acc=${String(v.accuracyPct).padStart(5)}% | Q=${v.decodedSokuonCount}/${v.expectedSokuonCount} | span=${v.cochlearVowelSpanDb}dB | reasons=[${v.reasons.join(", ")}]`
    );
  }
  console.log("\n=== Stage 10C: Same-KOE1 Deterministic Harmonics (Hanabi/Husky) vs Frozen Noise-Ring Rayleigh Lottery (Core) ===");
  console.log(JSON.stringify(rep.suite10C, null, 2));
}
