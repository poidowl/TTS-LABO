/**
 * src/yata_ear_bridge.mjs — tts-lab mirror axes (T11..T25) given yata-style names (F79..F93)
 *
 * PROPOSAL / NOT PART OF YATA: the F79..F93 ids below do NOT exist in poidowl/yata. They are
 * tts-lab's own Zero-FFT time-domain mirror axes T11..T25 (see mirror_audit.mjs), relabelled in
 * yata's falsifier shape (diagnostic_only; F1..F6 remain yata's sole core veto) so that they could
 * be proposed to yata later. Nothing here imports or calls yata, and no yata release is implied.
 *
 * The "unitCaught" fields are internal iteration labels of a private experimental synthesizer that
 * is not part of this repository; "earQuote" is the listener's remark made when that axis was added.
 * The ear_precedents export is a plain JSON payload in a proposed shape, not an existing yata file.
 *
 * License: MIT (0 KB external dependencies, 0 KB recorded audio weights)
 */

import { evaluateMirror16 } from "./mirror_audit.mjs";

const YATA_EAR_AXES_F79_F93_AND_F94 = Object.freeze([
  {
    yataId: "F79_ANDROID_HIGH_BAND_COMB_LOCK",
    ttsLabId: "T11_ANDROID_HIGH_BAND_LOCK",
    unitCaught: "Unit-01 (初号機)",
    tier: "diagnostic_only",
    earQuote: "ささやきが一番ヒトに近い。あとはアンドロイド感アリアリ",
    acoustics: "3-stage differentiator causes >2.5 kHz periodic harmonic comb (+22 dB tilt inversion) locking high-band autocorrelation R(T0) > 0.64.",
    causalFixSan0: "Replace multi-stage differentiator with viscoelastic LF return phase + 1st-order spherical-baffle lip radiation.",
  },
  {
    yataId: "F80_STATIC_SLACK_ADDUCTION_MUMBLE",
    ttsLabId: "T12_SLACK_GLOTTAL_MUMBLE",
    unitCaught: "Unit-02 (二号機)",
    tier: "diagnostic_only",
    earQuote: "ささやきベースだからか元気ないな(^p^)",
    acoustics: "Static whisper-derived glottal tilt yields <3.4 dB 1.1-3.3 kHz presence swing between top-30% accented vowels and bottom-30% soft tails.",
    causalFixSan0: "Couple intra-phrase vocal-fold adduction dynamically to pitch-accent nuclei (+5 to +9 dB bite swing).",
  },
  {
    yataId: "F81_FALSETTO_H2_BOTTLE_HOLLOW",
    ttsLabId: "T13_FALSETTO_H2_BOTTLE_HOLLOW",
    unitCaught: "Unit-03 (参号機)",
    relatedYataAxis: "Would complement a missing-H1-foundation check at F0 >= 285 Hz (no such axis exists in yata yet)",
    tier: "diagnostic_only",
    earQuote: "若いお兄さんが裏声で話してるとこまで来たで",
    acoustics: "2*F0 (540-960 Hz) overpowers H1 (<430 Hz) by >+2.65 dB with 1.55 kHz pharyngeal hollow dip, mimicking strained male falsetto.",
    causalFixSan0: "Maintain girl modal H1 contact foundation and short-pharynx female F1/F2 ratio.",
  },
  {
    yataId: "F82_ANDROGYNOUS_GLOTTAL_SLAM_NO_SILK",
    ttsLabId: "T14_ANDROGYNOUS_CHEST_NO_SILK",
    unitCaught: "Unit-04 (四号機)",
    tier: "diagnostic_only",
    earQuote: "だいぶ中性的にはなったかなー なんでこんな女性感に欠けるんやろか",
    acoustics: "Hard boyish glottal closure skew (dSkew > 0.68) combined with missing >3.5 kHz mucosal-edge shimmer (ripples < 5.9 /ms).",
    causalFixSan0: "Introduce female posterior-chink cushion (OQ 0.56-0.68) and high-band mucosal-peel ripple shimmer.",
  },
  {
    yataId: "F83_RESIDUAL_MALE_F3_SKELETON",
    ttsLabId: "T15_MALE_F3_SKELETON_LOW_RIPPLE",
    unitCaught: "Unit-05 (五号機)",
    tier: "diagnostic_only",
    earQuote: "女が１ おとこが８ くらいに改善したよ",
    acoustics: "Log-lag recurrence lump at tau = 0.40-0.51 ms (~1.96-2.50 kHz adult-male F3 skeleton) with 48 kHz ripple deficit.",
    causalFixSan0: "Shorten effective vocal tract to ~12.2 cm petite-female geometry (F3 >= 3350 Hz, F4 >= 4350 Hz).",
  },
  {
    yataId: "F84_MUFFLED_F2_SLURRED_DICTION",
    ttsLabId: "T16_MUFFLED_F2_SLURRED_DICTION",
    unitCaught: "Unit-06 (六号機)",
    tier: "diagnostic_only",
    earQuote: "滑舌が悪くなってたのを我慢してたけど、ぼつぼつ限界か。なのにまだ女っぽくない",
    acoustics: "Over-damped F2 bandwidth (>550 Hz) buries 1.1-3.3 kHz oral articulation (loudBite < -4.35 dB or softBite < -11.65 dB).",
    causalFixSan0: "Keep oral F2 bandwidth crisp (140-235 Hz) with C0-continuous female consonant locus coarticulation.",
  },
  {
    yataId: "F85_BELTED_EFFORT_SLOPE_AND_JITTER_HOARSENESS",
    ttsLabId: "T17_BELTED_EFFORT_HOARSE_DRIFT",
    unitCaught: "Unit-07/08 (七〜八号機)",
    relatedYataAxis: "Loosely related to yata F74_POST_AGC_GAIN_SWAY (different measurement: high-F0 effort-pitch coupling)",
    tier: "diagnostic_only",
    earQuote: "ぶりっ子まではすこーしつやがあって...",
    acoustics: "Excessive dB/semitone shouting slope (>1.18 dB/st) or cycle-to-cycle hoarse drift (>0.365) on high female pitch peaks.",
    causalFixSan0: "Poised subglottal effort law (~0.1-0.9 dB/st) with smooth viscoelastic laryngeal hysteresis.",
  },
  {
    yataId: "F86_DRY_UNCOUPLED_OBSTRUENT_OR_MALE_WHISPER",
    ttsLabId: "T18_DRY_CONSONANT_OR_MALE_WHISPER",
    unitCaught: "Unit-08 (八号機)",
    tier: "diagnostic_only",
    earQuote: "部分部分子音がカスカスしてるけど / ささやきにすると裏声の若い男になるなーー",
    acoustics: "Unvoiced obstruents have >+2.6 dB dry 6-11 kHz sandpaper hiss over 2.8 kHz oral cavity body; or whisper falls back to 17 cm male F3.",
    causalFixSan0: "Couple fricative/burst jet through moist front-oral cavity resonance and lock whisper to 12.2 cm female VTL.",
  },
  {
    yataId: "F87_PHARYNGEAL_NOISE_FAKE_RIPPLE_RASP",
    ttsLabId: "T19_PHARYNGEAL_NOISE_RASP",
    unitCaught: "Unit-09 (九号機)",
    tier: "diagnostic_only",
    earQuote: "喉の奥からかすかす カスカス 音がする でも 娘感あるにはあるよ",
    acoustics: "Goodharted ripple count via random pharyngeal aspiration noise collapses 2.5-5 kHz harmonic periodicity R(T0) < 0.68.",
    causalFixSan0: "Drive high-band female gloss deterministically from periodic Titze mucosal-peel vocal-fold kinematics (R(T0) >= 0.78).",
  },
  {
    yataId: "F88_FIXED_WAVEGUIDE_COMB_AND_PITCH_SHELF",
    ttsLabId: "T20_ROBOTIC_COMB_OR_PITCH_SHELF",
    unitCaught: "Unit-10 (拾号機)",
    tier: "diagnostic_only",
    earQuote: "うん。男女で言えば、女より。ヒトかロボかでいえば、ロボより(^p^)",
    acoustics: "Fixed 0.685 ms delay-line comb prominence (>0.065) and flat MIDI pitch shelves with rigid cycleDrift < 0.165.",
    causalFixSan0: "Eliminate fixed delay feedback comb; drive formants with continuous Fujisaki pitch arches and physiological micro-tremor.",
  },
  {
    yataId: "F89_ANDROGYNOUS_MID_CHEST_BULK",
    ttsLabId: "T21_MID_CHEST_BULK_AND_CLONE_DRIFT",
    unitCaught: "Unit-11 (拾壱号機)",
    tier: "diagnostic_only",
    earQuote: "カスカス、消えた。ロボとヒトのちょうど中間、しかし中性的な声になったなぁ",
    acoustics: "Excessive 1.2-2.5 kHz H3-H5 chest bulk relative to <1.15 kHz open-F1/H1 foundation (mid/low > -8.35 dB) flattens feminine spectral waist.",
    causalFixSan0: "Concave vocal-fold adduction law (ad^2.3) naturally tucks unaccented mid harmonics at the glottis without post-hoc notch EQ.",
  },
  {
    yataId: "F90_SUBHARMONIC_DIPLOPHONIA_AND_DARK_VALLEY",
    ttsLabId: "T22_SUBHARMONIC_CRACK_OR_DARK_VALLEY",
    unitCaught: "Unit-12 (拾弐号機)",
    tier: "diagnostic_only",
    earQuote: "ノーマルの 「かな」のとこだけ、なんか光ってる",
    acoustics: "Unfiltered per-cycle shimmer triggers F0/2 (~190 Hz) alternating-cycle octave cracks, or non-accented morae sink below softBite -10.15 dB.",
    causalFixSan0: "Filter per-cycle shimmer through Nyquist-zero (1 + z^-1)/2 mucosal filter (exact zero at F0/2) and keep all-mora open-mouth radiance.",
  },
  {
    yataId: "F91_COCHLEAR_PHASE_LOCK_CLICK_BUZZER",
    ttsLabId: "T23_COCHLEAR_PHASE_LOCK_BUZZER",
    unitCaught: "Unit-13 (拾参号機)",
    tier: "diagnostic_only",
    earQuote: "こいつは、ささやき以外はかるーーーーーくブザー病やな",
    acoustics: "Zero-delay parallel resonators + 75 us closure needle align H6-H15 phases into one cochlear ERB (1.8-5.5 kHz) click per period (crest P90 >= 3.98 & med >= 3.00).",
    causalFixSan0: "Soften closure transient and stagger high-band silk stages across lossless Schroeder all-pass phase dispersion.",
  },
  {
    yataId: "F92_CULDESAC_PINCHED_TWANG_OR_WHISPER_SIZZLE",
    ttsLabId: "T24_PINCHED_CULDESAC_OR_WHISPER_SIZZLE",
    unitCaught: "Unit-14 (拾四号機)",
    tier: "diagnostic_only",
    earQuote: "はなつまんでしゃべってるなぁ ささやきはマシ。でもささやきはシャリついとる",
    acoustics: "655 Hz anti-resonance notch + +8 dB 4.1 kHz pharyngeal twang creates pinched-nose voice; on whisper, 55 us click + 5-9 kHz white noise creates metallic sizzle.",
    causalFixSan0: "Remove oral anti-resonance notch; drive whisper with 2-pole laminar velvet breath (zero 55 us click needle).",
  },
  {
    yataId: "F93_HYPERNASAL_F1_COLLAPSE_AND_ALLPOLE_BYPASS_HONK",
    ttsLabId: "T25_HYPERNASAL_F1_COLLAPSE_AND_TWANG",
    unitCaught: "Unit-15 (拾伍号機 Modal)",
    relatedYataAxis: "Extends F68_NASAL_PEAK_PROMINENCE with House-Stevens A1 suppression & parallel all-pole DC-bypass anti-resonance check",
    tier: "diagnostic_only",
    earQuote: "ささやき以外はハナツマミ声すぎてつかいもんならんな",
    acoustics: "Post-hoc 860 Hz fixed honk pole + 1820 Hz notch + parallel all-pole DC-gain=1 bypass cancels moving oral F1 (oral/murmur < 0 dB, F1 < F2 on /a,o,u/) and leaves twang/oralMed > -12.8 dB.",
    causalFixSan0: "Pure open-mouth 5-formant cascade primary (>85% vowel energy, B1=86-104 Hz, spherical-baffle lip differentiation, SAN=0.00) + strictly bandpass-isolated >5.7 kHz airy silk.",
  },
  {
    yataId: "F94_BANDPASS_HISS_SHELF",
    ttsLabId: "T26_BANDPASS_HISS_SHELF",
    unitCaught: "DM12 Shari-Shari X-Ray (S1, S3, S4, S6, F0..F3)",
    relatedYataAxis: "Implemented directly in poidowl/yata (dev/v0.14) as F75_BANDPASS_HISS_SHELF",
    tier: "diagnostic_only",
    earQuote: "しゃりしゃりというか…S1とS3とS4とS6、しゃりっとる",
    acoustics: "Audible 5.5-8.5 kHz hiss trapped below an abrupt >8.5 kHz brick-wall cutoff (Parseval-normalized 6.8 kHz / 10 kHz 4th-order SVF cliff >= +16.5 dB, 6.8/3.6 kHz active-frame lower quartile > 0 dB, shelfRel >= -48.5 dB, non-tonal lagR < 0.45).",
    causalFixSan0: "Replace brick-wall upper-band cutoff with smooth broadband upper-air taper past 8.5 kHz and continuous harmonic-to-residual crossover.",
  },
]);

export const YATA_EAR_AXES_F79_F94 = YATA_EAR_AXES_F79_F93_AND_F94;
export const YATA_EAR_AXES_F79_F93 = Object.freeze(YATA_EAR_AXES_F79_F94.slice(0, 15));

/**
 * Evaluate the 16 tts-lab mirror axes (T11..T26) and return them under yata-style ids (F79..F94).
 */
export function evaluateYataEarFalsifiers(samples, sampleRate, opts = {}) {
  const audit = opts.mirrorResult || evaluateMirror16(samples, sampleRate, opts);
  const byTtsId = new Map(audit.mirrors.map((m) => [m.id, m]));
  const falsifiers = YATA_EAR_AXES_F79_F94.map((meta) => {
    const m = byTtsId.get(meta.ttsLabId);
    return {
      id: meta.yataId,
      ttsLabId: meta.ttsLabId,
      tier: meta.tier,
      observed: m ? m.observed !== false : true,
      triggered: m ? Boolean(m.triggered) : false,
      score: m ? m.score : 0,
      evidence: m ? m.evidence : "",
      earQuote: meta.earQuote,
    };
  });
  return {
    schemaVersion: "yata-ear-bridge/v0.9",
    sanPostEqPenalty: 0.0,
    triggeredCount: falsifiers.filter((f) => f.triggered).length,
    falsifiers,
    invariants: audit.invariants,
  };
}

/**
 * Export a proposed ear_precedents payload (shape v0.9). Not an existing yata file; nothing is merged anywhere.
 */
export function exportYataEarPrecedentsJson() {
  return {
    version: "0.9-ear-precedents-proposal",
    source: "tts-lab ear-to-axis iterations 01..16 + DM12 shari-shari X-ray",
    coreVetoPolicy: "unchanged (F1..F6 sole veto core; F79..F94 diagnostic_only; F94 mirrors yata F75_BANDPASS_HISS_SHELF)",
    precedents: YATA_EAR_AXES_F79_F94.map((ax, idx) => ({
      precedent_id: `EP_EAR_${String(idx + 1).padStart(2, "0")}`,
      falsifier_id: ax.yataId,
      tts_lab_mirror: ax.ttsLabId,
      generation_caught: ax.unitCaught,
      listener_verdict_ja: ax.earQuote,
      acoustic_mechanism: ax.acoustics,
      causal_remedy_san0: ax.causalFixSan0,
      related_yata_axis: ax.relatedYataAxis || null,
    })),
  };
}

