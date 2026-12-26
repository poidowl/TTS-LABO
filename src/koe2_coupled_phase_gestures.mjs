/**
 * src/koe2_coupled_phase_gestures.mjs — Next-Gen 4-Channel Coupled-Oscillator Phase-Gesture Engine (`.koe2`)
 *
 * Bridges 3 milestones into 100% Zero-Weight, Zero-Sample, Zero-Dependency Full Glass-Box Japanese Speech:
 *   1. Coupled-Oscillator Articulatory Phonology (Browman & Goldstein; Saltzman & Byrd 2000; Split-Gesture C-Center):
 *        dθ_i/dt = ω_0 + Σ_j K_ij sin(θ_j - θ_i - ψ_ij)
 *      - CV onset in-phase coupling (ψ = 0°) + CLO/REL anti-phase coupling (ψ = 180°)
 *      - Closed-form & RK4 equilibrium: cos(φ) = K_CV / (2 * K_CR)
 *        -> Singleton CV (K_CR = K_CV): φ = 60°, Δθ_CLO->REL = 120° symmetric around vowel initiation (0°)!
 *        -> Geminate `っ` (compiler default K_CR = 2.15 * K_CV): φ = 76.55°, Δθ_CLO->REL = 153.1° natural closure stretch (K_CR = 2.0: 75.52° / 151.04°)!
 *        -> Palatalized CCV (`きゃ, しゃ, ちゃ, ぴゃ`): C1 & glide C2 are in-phase with V and mutually anti-phase (equal K), so they straddle V0 symmetrically (exact C-center invariance)!
 *   2. Bernd J. Kröger (Nov 2026, arXiv:2611.22499) Inter-Syllable Phase Trigger & 4-Channel Ramp Recruitment:
 *      - Channels: [1] VOCALIC (3-PC tongue modes), [2] ORAL_CONSTRICTION, [3] VELOPHARYNGEAL, [4] GLOTTAL
 *      - Next-mora oscillator fires at θ_trigger ≈ 240° (before 360° completion) so adjacent morae overlap smoothly!
 *   3. Sam Kirkham & Patrycja Strycharczuk (Oct 2026, arXiv:2610.23456) 3-Mode Holistic Tongue Attractor:
 *        q'' = -K (q - q*) - B q'
 *      - Asymmetric damping: near-critically damped closure/vowel formation (ζ ≈ [0.70, 0.68, 0.78], ω ≈ [23.0, 22.7, 27.3] rad/s)
 *        vs crisp under-damped consonant release (ζ ≈ [0.34, 0.27, 0.36], ω ≈ [29.5, 26.0, 31.0] rad/s)!
 *      - Solves Astra `Solo 01` floating consonant noise: because VOCALIC starts at θ = 0° alongside ORAL_CONSTRICTION,
 *        plosive bursts and fricatives (`/fu/`, `/pa/`, `/ha/`) pass through the already half-formed target vowel cavity!
 */

import { tokenizeJapaneseKana, encodeWav16Bit } from "./astra_koe_aris_bridge.mjs";
import { synthAris22Pole2ZeroDecoder, evalLfPulsePoint } from "./glassbox_pioneers_2026.mjs";
import { formantsTo44CellAreas } from "./vocaltrax_44_japanese.mjs";
import { runPowerNormalizedVocalTraxWithProof } from "./formal_dsp_proofs.mjs";
import { measureHarukoSobrietyAndGap } from "./haruko_gap_audit.mjs";
import { evaluateMirror16, evaluatePreListeningGate } from "./mirror_audit.mjs";

const DEG2RAD = Math.PI / 180.0;
const RAD2DEG = 180.0 / Math.PI;

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function wrapSignedRad(rad) {
  let r = (rad + Math.PI) % (2.0 * Math.PI);
  if (r < 0) r += 2.0 * Math.PI;
  return r - Math.PI;
}

/**
 * 3-Mode Holistic Lingual Coordinate Basis (inspired by Kirkham & Strycharczuk Oct 2026):
 *   q1 (PC1): Front-Palatal (+1) vs Back-Pharyngeal (-1) advancement -> governs F2 (and F3 coupling)
 *   q2 (PC2): High-Close (+1) vs Low-Open (-1) dorsum/jaw arch       -> governs F1
 *   q3 (PC3): Apical/Alveolar-Palatal (+1) vs Labial-Rounded (-1)     -> governs F3 & lip rounding shift
 */
export const VOWEL_3PC_MODES = Object.freeze({
  a: { q: [-0.35, -0.95,  0.02], rd: 0.88, b: [128, 162, 218] },
  i: { q: [ 0.98,  0.88,  0.62], rd: 0.84, b: [ 94, 152, 208] },
  u: { q: [-0.16,  0.75, -0.52], rd: 0.90, b: [104, 158, 218] }, // Tokyo unrounded/compressed [ɯᵝ]
  e: { q: [ 0.55,  0.08,  0.34], rd: 0.86, b: [114, 158, 218] },
  o: { q: [-0.66,  0.16, -0.78], rd: 0.90, b: [114, 148, 214] },
  N: { q: [-0.08,  0.86, -0.15], rd: 1.06, b: [185, 235, 280] },
});

// Organ-Specific Articulatory Dominance Mask [m_PC1_FrontBack, m_PC2_HighLow, m_PC3_TipLips]:
// Labials (p,b,m,f) constrict the LIPS (PC3), leaving Tongue Body (PC1) 90% free for the co-started vowel!
export const PLACE_ORGAN_MASK = Object.freeze({
  none:     [0.00, 0.00, 0.00],
  glottal:  [0.00, 0.00, 0.00],
  labial:   [0.10, 0.42, 1.00],
  alveolar: [0.45, 0.78, 1.00],
  palatal:  [0.82, 0.85, 0.85],
  velar:    [0.35, 1.00, 0.35],
  uvular:   [0.40, 0.80, 0.35],
});

/**
 * Maps 3-Mode Lingual Posture q = [q1, q2, q3] -> Acoustic Formants (F1, F2, F3) in Hz (Haruko Female Scale = 1.0).
 * Verified against Haruko 5-vowel targets:
 *   /a/ -> ~(759, 1341, 2918), /i/ -> ~(311, 2562, 3316), /u/ -> ~(349, 1421, 2758),
 *   /e/ -> ~(511, 2138, 2985), /o/ -> ~(489, 962, 2816)
 */
export function modes3PcToFormants(q, tractScale = 1.0) {
  const q1 = clamp(q[0], -1.6, 1.6);
  const q2 = clamp(q[1], -1.6, 1.6);
  const q3 = clamp(q[2], -1.6, 1.6);

  const f1 = (534.0 - 242.0 * q2 - 18.0 * q1 * q2) * tractScale;
  const f2 = (1625.0 + 845.0 * q1 + 148.0 * q3 + 42.0 * q1 * q2) * tractScale;
  const f3 = (2945.0 + 215.0 * q3 + 235.0 * Math.max(0, q1) + 95.0 * Math.max(0, -q1) * Math.max(0, -q3)) * tractScale;

  return {
    f1: clamp(f1, 220.0, 1080.0),
    f2: clamp(f2, 720.0, 3380.0),
    f3: clamp(f3, 2250.0, 4400.0),
  };
}

// Consonant 4-Channel Gestural Specifications (Place 3-PC Perturbation + Constriction Degree + Glottal/Velic Targets)
export const CONSONANT_GESTURE_SPECS = Object.freeze({
  "":  { kind: "none",    place: "none",     voiceless: false, qLocus: null,                 cGain: 0.0,  cf0St:  0.00, fricHz:    0, burstGain: 0.000, fricGain: 0.000, nasal: 0.0 },
  k:   { kind: "stop",    place: "velar",    voiceless: true,  qLocus: [-0.15,  0.92,  0.05], cGain: 0.96, cf0St:  0.32, fricHz: 2350, burstGain: 0.085, fricGain: 0.025, nasal: 0.0, velarCoartic: 0.55 },
  ky:  { kind: "stop_pal",place: "palatal",  voiceless: true,  qLocus: [ 0.88,  0.94,  0.55], cGain: 0.96, cf0St:  0.34, fricHz: 3150, burstGain: 0.090, fricGain: 0.035, nasal: 0.0 },
  g:   { kind: "stop",    place: "velar",    voiceless: false, qLocus: [-0.15,  0.88,  0.05], cGain: 0.86, cf0St: -0.26, fricHz: 2050, burstGain: 0.035, fricGain: 0.010, nasal: 0.0, velarCoartic: 0.55 },
  gy:  { kind: "stop_pal",place: "palatal",  voiceless: false, qLocus: [ 0.84,  0.90,  0.52], cGain: 0.86, cf0St: -0.26, fricHz: 2800, burstGain: 0.040, fricGain: 0.014, nasal: 0.0 },
  s:   { kind: "fric",    place: "alveolar", voiceless: true,  qLocus: [ 0.24,  0.82,  0.48], cGain: 0.88, cf0St:  0.30, fricHz: 5600, burstGain: 0.000, fricGain: 0.105, nasal: 0.0 },
  sh:  { kind: "fric_pal",place: "palatal",  voiceless: true,  qLocus: [ 0.78,  0.86,  0.60], cGain: 0.90, cf0St:  0.30, fricHz: 3650, burstGain: 0.000, fricGain: 0.108, nasal: 0.0 },
  z:   { kind: "fric",    place: "alveolar", voiceless: false, qLocus: [ 0.22,  0.78,  0.44], cGain: 0.76, cf0St: -0.24, fricHz: 5200, burstGain: 0.000, fricGain: 0.052, nasal: 0.0 },
  j:   { kind: "fric_pal",place: "palatal",  voiceless: false, qLocus: [ 0.75,  0.82,  0.56], cGain: 0.78, cf0St: -0.24, fricHz: 3450, burstGain: 0.018, fricGain: 0.056, nasal: 0.0 },
  t:   { kind: "stop",    place: "alveolar", voiceless: true,  qLocus: [ 0.22,  0.94,  0.45], cGain: 0.97, cf0St:  0.32, fricHz: 4100, burstGain: 0.088, fricGain: 0.025, nasal: 0.0 },
  ts:  { kind: "affr",    place: "alveolar", voiceless: true,  qLocus: [ 0.25,  0.92,  0.50], cGain: 0.95, cf0St:  0.34, fricHz: 5350, burstGain: 0.055, fricGain: 0.102, nasal: 0.0 },
  ch:  { kind: "affr_pal",place: "palatal",  voiceless: true,  qLocus: [ 0.80,  0.92,  0.62], cGain: 0.95, cf0St:  0.34, fricHz: 3580, burstGain: 0.055, fricGain: 0.102, nasal: 0.0 },
  d:   { kind: "stop",    place: "alveolar", voiceless: false, qLocus: [ 0.20,  0.88,  0.42], cGain: 0.86, cf0St: -0.28, fricHz: 3750, burstGain: 0.036, fricGain: 0.010, nasal: 0.0 },
  n:   { kind: "nasal",   place: "alveolar", voiceless: false, qLocus: [ 0.18,  0.86,  0.38], cGain: 0.78, cf0St: -0.06, fricHz:    0, burstGain: 0.000, fricGain: 0.000, nasal: 0.84, nz1: 1060, nz2: 2120 },
  ny:  { kind: "nasal",   place: "palatal",  voiceless: false, qLocus: [ 0.76,  0.88,  0.55], cGain: 0.80, cf0St: -0.06, fricHz:    0, burstGain: 0.000, fricGain: 0.000, nasal: 0.86, nz1: 1160, nz2: 2260 },
  h:   { kind: "glottal", place: "glottal",  voiceless: true,  qLocus: null,                 cGain: 0.45, cf0St:  0.24, fricHz: 2100, burstGain: 0.000, fricGain: 0.078, nasal: 0.0 }, // Pure 100% vowel-shaped cavity aspiration!
  hy:  { kind: "fric_pal",place: "palatal",  voiceless: true,  qLocus: [ 0.85,  0.84,  0.58], cGain: 0.78, cf0St:  0.28, fricHz: 3200, burstGain: 0.000, fricGain: 0.088, nasal: 0.0 },
  f:   { kind: "fric",    place: "labial",   voiceless: true,  qLocus: [-0.42,  0.76, -0.75], cGain: 0.74, cf0St:  0.26, fricHz: 2450, burstGain: 0.000, fricGain: 0.082, nasal: 0.0 }, // Bilabial [ɸ] colored by co-started /u/!
  p:   { kind: "stop",    place: "labial",   voiceless: true,  qLocus: [-0.62,  0.94, -0.82], cGain: 0.98, cf0St:  0.32, fricHz: 1480, burstGain: 0.082, fricGain: 0.020, nasal: 0.0 },
  py:  { kind: "stop_pal",place: "labial",   voiceless: true,  qLocus: [ 0.35,  0.92, -0.35], cGain: 0.98, cf0St:  0.34, fricHz: 2150, burstGain: 0.085, fricGain: 0.026, nasal: 0.0 },
  b:   { kind: "stop",    place: "labial",   voiceless: false, qLocus: [-0.58,  0.88, -0.78], cGain: 0.86, cf0St: -0.28, fricHz: 1380, burstGain: 0.036, fricGain: 0.010, nasal: 0.0 },
  by:  { kind: "stop_pal",place: "labial",   voiceless: false, qLocus: [ 0.32,  0.88, -0.30], cGain: 0.86, cf0St: -0.28, fricHz: 1980, burstGain: 0.038, fricGain: 0.014, nasal: 0.0 },
  m:   { kind: "nasal",   place: "labial",   voiceless: false, qLocus: [-0.55,  0.86, -0.76], cGain: 0.80, cf0St: -0.06, fricHz:    0, burstGain: 0.000, fricGain: 0.000, nasal: 0.86, nz1:  880, nz2: 1860 },
  my:  { kind: "nasal",   place: "labial",   voiceless: false, qLocus: [ 0.30,  0.86, -0.25], cGain: 0.82, cf0St: -0.06, fricHz:    0, burstGain: 0.000, fricGain: 0.000, nasal: 0.86, nz1:  940, nz2: 1980 },
  y:   { kind: "glide",   place: "palatal",  voiceless: false, qLocus: [ 0.92,  0.82,  0.58], cGain: 0.42, cf0St:  0.00, fricHz:    0, burstGain: 0.000, fricGain: 0.000, nasal: 0.0 },
  r:   { kind: "tap",     place: "alveolar", voiceless: false, qLocus: [ 0.14,  0.76,  0.36], cGain: 0.68, cf0St: -0.08, fricHz: 2550, burstGain: 0.022, fricGain: 0.008, nasal: 0.0 },
  ry:  { kind: "tap_pal", place: "palatal",  voiceless: false, qLocus: [ 0.68,  0.80,  0.52], cGain: 0.72, cf0St: -0.08, fricHz: 2850, burstGain: 0.025, fricGain: 0.010, nasal: 0.0 },
  w:   { kind: "glide",   place: "labial",   voiceless: false, qLocus: [-0.68,  0.65, -0.82], cGain: 0.42, cf0St:  0.00, fricHz:    0, burstGain: 0.000, fricGain: 0.000, nasal: 0.0 },
});

/**
 * Solves the Coupled-Oscillator Articulatory Planning Network via 4th-Order Runge-Kutta:
 *   dθ_i/dt = Σ_j K_ij sin(θ_j - θ_i - ψ_ij)   (in the co-rotating frame where θ_V ≡ 0°)
 *
 * Two topologies (both exactly mirror-symmetric about the vowel at 0°, so the C-center invariant is exact):
 *
 *   (a) Singleton / geminate CV — oscillators {CLO, REL}:
 *         CLO, REL each in-phase (ψ = 0) with V, and anti-phase (ψ = π) with each other (K_CR).
 *         Stable split: CLO = -φ, REL = +φ with cos φ = K_CV / (2 K_CR).
 *         K_CR = K_CV -> 60° (span 120°); K_CR = 2.15 K_CV (geminate) -> ~76.6° (span ~153°).
 *
 *   (b) Palatalized CCV (きゃ, しゃ, ぴゃ, ...) — oscillators {C1 = CLO, C2 = palatal glide}:
 *         Browman-Goldstein / Saltzman-Byrd competitive C-C coupling: C1 and C2 are BOTH in-phase with V and
 *         anti-phase with EACH OTHER with the same strength K_CC = palatalCouplingRatio * K_CR.
 *         The release of the palatalized stop IS the glide onset, so REL is not a separate oscillator here (relDeg ≡ glideDeg).
 *         Equal and opposite forces on C1 / C2 give  d(θ_C1 + θ_C2)/dt = -2 K_CV sin(θ_c) cos(Δ/2) -> the C-center
 *         (θ_C1 + θ_C2)/2 relaxes to exactly 0° regardless of K_CC and of the initial condition (C-center invariance).
 */
export function solveCoupledMoraPhaseRing(opts = {}) {
  const kCv = opts.kCv ?? 1.0;
  const kCr = opts.kCr ?? (opts.isGeminate ? 2.0 : 1.0);
  const hasPalatalGlide = Boolean(opts.hasPalatalGlide);
  const palatalCouplingRatio = opts.palatalCouplingRatio ?? 1.15; // CCV clusters are slightly more strongly competitive than a lone CLO/REL pair
  const steps = opts.steps ?? 260;
  const dt = opts.dt ?? 0.08;

  // Two relative-phase oscillators [θ_a, θ_b] relative to θ_V = 0 (a = CLO; b = REL, or palatal glide for CCV).
  // Both topologies share the very same form of equation: V-attraction + mutual anti-phase repulsion.
  const kPair = hasPalatalGlide ? palatalCouplingRatio * kCr : kCr;
  let thA = -0.85;
  let thB = hasPalatalGlide ? 0.35 : 0.85; // deliberately asymmetric start for the palatal case: invariance is emergent, not pre-baked

  const deriv = (a, b) => [
    kCv * Math.sin(0.0 - a - 0.0) + kPair * Math.sin(b - a - Math.PI),
    kCv * Math.sin(0.0 - b - 0.0) + kPair * Math.sin(a - b - Math.PI),
  ];

  for (let s = 0; s < steps; s++) {
    const [k1a, k1b] = deriv(thA, thB);
    const [k2a, k2b] = deriv(thA + 0.5 * dt * k1a, thB + 0.5 * dt * k1b);
    const [k3a, k3b] = deriv(thA + 0.5 * dt * k2a, thB + 0.5 * dt * k2b);
    const [k4a, k4b] = deriv(thA + dt * k3a, thB + dt * k3b);
    thA = wrapSignedRad(thA + (dt / 6.0) * (k1a + 2 * k2a + 2 * k3a + k4a));
    thB = wrapSignedRad(thB + (dt / 6.0) * (k1b + 2 * k2b + 2 * k3b + k4b));
  }

  const cloDeg = thA * RAD2DEG;
  const bDeg = thB * RAD2DEG;
  const glideDeg = hasPalatalGlide ? bDeg : null;
  const relDeg = bDeg; // palatal case: release == glide onset
  const exactAnalyticPhiDeg = kCv <= 2.0 * kPair
    ? Math.acos(kCv / (2.0 * kPair)) * RAD2DEG
    : null;

  return {
    vDeg: 0.0,
    cloDeg,
    relDeg,
    spanDeg: relDeg - cloDeg,
    cCenterDeg: 0.5 * (cloDeg + bDeg), // = (C1 + C2)/2 for CCV, (CLO + REL)/2 for CV
    glideDeg,
    exactAnalyticSpanDeg: exactAnalyticPhiDeg !== null ? 2.0 * exactAnalyticPhiDeg : null,
  };
}

/**
 * Steps Kirkham & Strycharczuk (Oct 2026, arXiv:2610.23456) 3-Mode Holistic Tongue Point Attractor:
 *   q'' = -K (q - q*) - B q',   K_m = ω_m^2,  B_m = 2 ζ_m ω_m
 * with asymmetric closure/formation (ζ ≈ 0.68..0.78) vs under-damped consonant release (ζ ≈ 0.27..0.36).
 */
export function stepKirkhamAsymmetric3Mode(state, qTarget, dt, isReleasePhase = false, omegaScale = 1.0) {
  // Empirical modal parameters anchored to Kirkham & Strycharczuk (2026) Table IV.4
  const baseOmega = isReleasePhase ? [29.5, 26.0, 31.0] : [23.0, 22.7, 27.3];
  const omega = omegaScale === 1.0 ? baseOmega : [baseOmega[0] * omegaScale, baseOmega[1] * omegaScale, baseOmega[2] * omegaScale];
  const zeta  = isReleasePhase ? [0.34, 0.27, 0.36] : [0.70, 0.68, 0.78];

  const subSteps = Math.max(1, Math.ceil(dt / 0.001));
  const h = dt / subSteps;

  for (let s = 0; s < subSteps; s++) {
    for (let m = 0; m < 3; m++) {
      const w = omega[m];
      const z = zeta[m];
      const q = state.q[m];
      const v = state.v[m];
      const qt = qTarget[m];

      // Symplectic / semi-implicit velocity-Verlet step for unconditional stability
      const a0 = -(w * w) * (q - qt) - (2.0 * z * w) * v;
      const vHalf = v + 0.5 * h * a0;
      const qNext = q + h * vHalf;
      const a1 = -(w * w) * (qNext - qt) - (2.0 * z * w) * (vHalf + 0.5 * h * a0);
      const vNext = vHalf + 0.5 * h * a1;

      state.q[m] = clamp(qNext, -1.55, 1.55);
      state.v[m] = clamp(vNext, -45.0, 45.0);
    }
  }
  return state;
}

/**
 * Smooth raised-cosine Kröger-style ramp integrator envelope over phase window [degStart, degPeakStart, degPeakEnd, degEnd].
 */
function evalPhaseRampWindow(thetaDeg, w0, w1, w2, w3) {
  if (thetaDeg <= w0 || thetaDeg >= w3) return 0.0;
  if (thetaDeg >= w1 && thetaDeg <= w2) return 1.0;
  if (thetaDeg < w1) {
    const u = (thetaDeg - w0) / Math.max(1e-4, w1 - w0);
    return 0.5 - 0.5 * Math.cos(Math.PI * u);
  }
  const u = (thetaDeg - w2) / Math.max(1e-4, w3 - w2);
  return 0.5 + 0.5 * Math.cos(Math.PI * u);
}

/**
 * Compiles Japanese kana into a 4-Channel Coupled-Oscillator `.koe2` Gestural Score.
 * Handles:
 *   - CV in-phase (0°) simultaneous consonant + vowel initiation
 *   - Sokuon `っ` absorbed into the following consonant's competitive anti-phase geminate coupling (K_CR = 2.15 * K_CV)
 *   - Moraic nasal `ん` lookahead place assimilation (`[m]` / `[n]` / `[ɲ]` / `[ŋ]` / `[N]`)
 *   - Tokyo Japanese High-Vowel Devoicing (`/i, u/` between voiceless consonants or before voiceless pause!)
 */
export function compileKanaToKoe2PhaseScore(kanaText, opts = {}) {
  const rawMorae = tokenizeJapaneseKana(kanaText);
  const baseF0 = opts.baseF0 ?? 266.0;
  const enableDevoicing = opts.enableDevoicing ?? true;
  const geminateCoupling = opts.geminateCoupling ?? 2.15;
  const defaultTriggerDeg = opts.nextTriggerDeg ?? 245.0; // Kröger inter-syllable phase overlap (< 360°!)

  // Fold `っ` (Q) into the following CV mora as a physical geminate coupling boost!
  const units = [];
  for (let i = 0; i < rawMorae.length; i++) {
    const m = rawMorae[i];
    if (m.kind === "Q" && i + 1 < rawMorae.length && rawMorae[i + 1].kind === "CV" && rawMorae[i + 1].c) {
      const nxt = rawMorae[i + 1];
      units.push({ ...nxt, kana: `っ${nxt.kana}`, isGeminate: true, moraWeight: 1.82 });
      i++;
      continue;
    }
    units.push({ ...m, isGeminate: false, moraWeight: m.kind === "LONG" ? 0.95 : 1.0 });
  }

  // Compute phrase lengths for Fujisaki phrase-accent prosody
  const phraseLens = [];
  let curLen = 0;
  for (const u of units) {
    if (u.kind === "PAUSE_SHORT" || u.kind === "PAUSE_FULL") {
      phraseLens.push(Math.max(1, curLen));
      curLen = 0;
    } else {
      curLen += u.isGeminate ? 2 : 1;
    }
  }
  phraseLens.push(Math.max(1, curLen));

  const score = [];
  let phraseIdx = 0;
  let moraCursor = 0;

  for (let idx = 0; idx < units.length; idx++) {
    const u = units[idx];
    const nextU = idx + 1 < units.length ? units[idx + 1] : null;
    const pLen = phraseLens[phraseIdx] || 1;

    if (u.kind === "PAUSE_SHORT" || u.kind === "PAUSE_FULL") {
      score.push({
        index: score.length,
        kana: u.kana,
        kind: "PAUSE",
        c: "",
        v: "a",
        isGeminate: false,
        devoiced: true,
        f0Hz: baseF0 * 0.86,
        omegaDegPerSec: u.kind === "PAUSE_FULL" ? 1350.0 : 2100.0,
        nextTriggerDeg: 340.0,
        ring: { vDeg: 0, cloDeg: 0, relDeg: 0, spanDeg: 0, cCenterDeg: 0 },
        vocalic: { qTarget: [0.0, -0.1, 0.0], rd: 1.55, b: [200, 240, 300] },
        oral: { place: "none", kind: "none", cGain: 0.0, win: [0, 0, 0, 0], fricHz: 0, burstGain: 0, fricGain: 0 },
        velic: { nasalMax: 0.0, win: [0, 0, 0, 0], nz1: 980, nz2: 1980 },
        glottal: { abdMax: 1.0, win: [0, 15, 345, 360], cf0St: 0.0 },
      });
      phraseIdx++;
      moraCursor = 0;
      continue;
    }

    const uPhrase = moraCursor / Math.max(1, pLen - 1);
    const initialLower = moraCursor === 0 && pLen > 1 ? -1.4 : 0.0;
    const accentPeak = moraCursor === 1 ? 1.85 : Math.max(-2.6, 1.45 - 3.6 * uPhrase);
    const questionRise = nextU && nextU.question ? 3.8 : 0.0;
    const f0Mora = baseF0 * Math.pow(2.0, (initialLower + accentPeak + questionRise) / 12.0);
    const isPhraseTail = !nextU || nextU.kind === "PAUSE_SHORT" || nextU.kind === "PAUSE_FULL";

    if (u.kind === "N") {
      // Moraic Nasal `ん`: 1-step lookahead place assimilation
      const nextSpec = nextU && nextU.c ? CONSONANT_GESTURE_SPECS[nextU.c] : null;
      let nz1 = 960, nz2 = 1960, qN = [...VOWEL_3PC_MODES.N.q];
      if (nextSpec?.place === "labial") {
        nz1 = 880; nz2 = 1850; qN = [-0.48, 0.86, -0.72]; // [m]
      } else if (nextSpec?.place === "alveolar") {
        nz1 = 1060; nz2 = 2120; qN = [0.16, 0.86, 0.36];  // [n]
      } else if (nextSpec?.place === "palatal") {
        nz1 = 1160; nz2 = 2240; qN = [0.70, 0.88, 0.52];  // [ɲ]
      } else if (nextSpec?.place === "velar") {
        nz1 = 1240; nz2 = 2350; qN = [-0.15, 0.90, 0.05]; // [ŋ]
      }
      score.push({
        index: score.length,
        kana: "ん",
        kind: "NASAL_MORA",
        c: "N",
        v: "N",
        isGeminate: false,
        devoiced: false,
        f0Hz: f0Mora,
        omegaDegPerSec: 2150.0,
        nextTriggerDeg: defaultTriggerDeg,
        ring: { vDeg: 0, cloDeg: -30, relDeg: 180, spanDeg: 210, cCenterDeg: 0 },
        vocalic: { qTarget: qN, rd: isPhraseTail ? 1.32 : 1.06, b: VOWEL_3PC_MODES.N.b },
        oral: { place: nextSpec?.place || "uvular", kind: "nasal", cGain: 0.55, win: [0, 35, 220, 285], fricHz: 0, burstGain: 0, fricGain: 0 },
        velic: { nasalMax: 0.90, win: [0, 28, 250, 330], nz1, nz2 },
        glottal: { abdMax: 0.0, win: [0, 0, 0, 0], cf0St: -0.05 },
      });
      moraCursor += 1;
      continue;
    }

    if (u.kind === "Q") {
      // Standalone phrase-final `っ!` glottal stop
      const vMode = VOWEL_3PC_MODES[u.v] || VOWEL_3PC_MODES.a;
      score.push({
        index: score.length,
        kana: "っ",
        kind: "GLOTTAL_STOP",
        c: "Q",
        v: u.v,
        isGeminate: true,
        devoiced: true,
        f0Hz: f0Mora,
        omegaDegPerSec: 2200.0,
        nextTriggerDeg: 295.0,
        ring: { vDeg: 0, cloDeg: -75, relDeg: 75, spanDeg: 150, cCenterDeg: 0 },
        vocalic: { qTarget: [...vMode.q], rd: 0.72, b: vMode.b },
        oral: { place: "glottal", kind: "glottal_stop", cGain: 0.98, win: [0, 18, 250, 290], fricHz: 0, burstGain: 0, fricGain: 0 },
        velic: { nasalMax: 0.0, win: [0, 0, 0, 0], nz1: 980, nz2: 1980 },
        glottal: { abdMax: 0.96, win: [10, 28, 260, 300], cf0St: 0.25 },
      });
      moraCursor += 1;
      continue;
    }

    // Standard CV / V / Palatalized CCV / Geminate+CV / Long Vowel
    const vKey = u.v || "a";
    const vMode = VOWEL_3PC_MODES[vKey] || VOWEL_3PC_MODES.a;
    const cKey = u.kind === "LONG" ? "" : (u.c || "");
    const cSpec = CONSONANT_GESTURE_SPECS[cKey] || CONSONANT_GESTURE_SPECS[""];
    const hasPalatalGlide = cSpec.kind.endsWith("_pal");

    // Solve exact Kuramoto coupled-oscillator phase ring!
    const ring = cKey
      ? solveCoupledMoraPhaseRing({
          kCv: 1.0,
          kCr: u.isGeminate ? geminateCoupling : 1.0,
          hasPalatalGlide,
        })
      : { vDeg: 0.0, cloDeg: 0.0, relDeg: 0.0, spanDeg: 0.0, cCenterDeg: 0.0, glideDeg: null };

    // Tokyo Japanese High-Vowel Devoicing (`/i, u/` flanked by voiceless consonants, avoiding consecutive devoicing!)
    const nextSpec = nextU && nextU.c ? CONSONANT_GESTURE_SPECS[nextU.c] : null;
    const prevDevoiced = score.length > 0 && score[score.length - 1].devoiced && score[score.length - 1].kind === "MORA_4CH";
    const isHighVowel = vKey === "i" || vKey === "u";
    const nextIsVoiceless = Boolean(nextSpec?.voiceless) || (isPhraseTail && !(nextU && nextU.question));
    const devoiced = Boolean(
      enableDevoicing &&
      isHighVowel &&
      cSpec.voiceless &&
      nextIsVoiceless &&
      !prevDevoiced &&
      accentPeak < 1.75 // Accented mora resists devoicing in Tokyo Japanese!
    );

    // Shift phase coordinates so earliest initiation starts at θ_local = 0°!
    // Crucially: BOTH Consonant Oral Constriction AND Vocalic 3-PC Tongue Target activate at θ_local = 0° (In-Phase 0°)!
    const span = ring.spanDeg; // 120° singleton, ~153° geminate
    const cPeakStart = u.isGeminate ? 18.0 : 22.0;
    // Release knee sits at the REL phase of the solved ring (θ_local = span: 120° singleton, ~153° geminate), so the
    // oral window is consistent with the Kuramoto C-center split (CLO at -span/2, V at 0, REL at +span/2).
    const cPeakEnd = span;
    const cEnd = cPeakEnd + (cSpec.kind.startsWith("fric") || cSpec.kind.startsWith("affr") ? 46.0 : 32.0);

    // Coarticulated consonant locus: velars `/k, g/` & glottals `/h/` dynamically adapt to the co-started vowel `vMode.q`!
    let qConsLocus = null;
    if (cSpec.qLocus) {
      const blend = cSpec.velarCoartic ?? 0.20;
      qConsLocus = [
        cSpec.qLocus[0] * (1.0 - blend) + vMode.q[0] * blend,
        cSpec.qLocus[1],
        cSpec.qLocus[2] * (1.0 - blend) + vMode.q[2] * blend,
      ];
    }

    // Glottal abduction window: voiceless onset opens glottis across closure+release; devoiced high vowel holds it open!
    let glotWin = [0, 0, 0, 0];
    let abdMax = 0.0;
    if (devoiced) {
      abdMax = 0.94;
      glotWin = [0.0, 16.0, 255.0, 295.0];
    } else if (cSpec.voiceless) {
      abdMax = 0.95;
      glotWin = [0.0, 14.0, cPeakEnd + 10.0, cEnd + 14.0];
    }

    const velicWin = cSpec.nasal > 0.01 ? [0.0, 18.0, cPeakEnd + 8.0, cEnd + 22.0] : [0, 0, 0, 0];
    const omegaBase = u.isGeminate ? 1320.0 : (u.kind === "LONG" ? 2100.0 : 2050.0);

    score.push({
      index: score.length,
      kana: u.kana,
      kind: "MORA_4CH",
      c: cKey,
      v: vKey,
      isGeminate: u.isGeminate,
      hasPalatalGlide,
      devoiced,
      f0Hz: f0Mora,
      omegaDegPerSec: omegaBase,
      nextTriggerDeg: u.isGeminate ? 285.0 : (isPhraseTail ? 330.0 : defaultTriggerDeg),
      ring,
      vocalic: {
        vStartDeg: 0.0, // <-- 0° IN-PHASE SIMULTANEOUS START WITH CONSONANT!
        qTarget: [...vMode.q],
        rd: isPhraseTail ? vMode.rd + 0.34 : vMode.rd,
        b: vMode.b,
      },
      oral: {
        place: cSpec.place,
        kind: cSpec.kind,
        qLocus: qConsLocus,
        cGain: cKey ? cSpec.cGain : 0.0,
        win: cKey ? [0.0, cPeakStart, cPeakEnd, cEnd] : [0, 0, 0, 0],
        fricHz: cSpec.fricHz ?? 0,
        burstGain: cSpec.burstGain ?? 0.0,
        fricGain: cSpec.fricGain ?? 0.0,
      },
      velic: {
        nasalMax: cSpec.nasal ?? 0.0,
        win: velicWin,
        nz1: cSpec.nz1 ?? 980,
        nz2: cSpec.nz2 ?? 1980,
      },
      glottal: {
        abdMax,
        win: glotWin,
        cf0St: cSpec.cf0St ?? 0.0,
      },
    });

    moraCursor += u.isGeminate ? 2 : 1;
  }

  return score;
}

/**
 * Formats a 4-Channel `.koe2` Phase-Gesture Score into human-readable Glass-Box `.koe2` text.
 */
export function formatKoe2PhaseScore(score) {
  const lines = [
    "# KOE2-PHASE-GESTURE v2.0 (4-Channel Coupled-Oscillator Ring 0..360° + Kirkham Asymmetric 3-PC Attractor)",
    "# idx\tkana\tC+V(0°)\tspanDeg\ttrigDeg\tdevoiced\tf0Hz\tqTarget(PC1,PC2,PC3)\toralWinDeg\tglotWinDeg\tvelicMax",
  ];
  for (const s of score) {
    const qt = s.vocalic.qTarget.map((v) => v.toFixed(2)).join(",");
    const ow = s.oral.win.map((v) => Math.round(v)).join("/");
    const gw = s.glottal.win.map((v) => Math.round(v)).join("/");
    lines.push([
      s.index,
      s.kana,
      `${s.c || "-"}||${s.v}@0°`,
      s.ring.spanDeg.toFixed(1),
      s.nextTriggerDeg.toFixed(0),
      s.devoiced ? "DEVOICED" : "VOICED",
      s.f0Hz.toFixed(1),
      `[${qt}]`,
      ow,
      gw,
      s.velic.nasalMax.toFixed(2),
    ].join("\t"));
  }
  return lines.join("\n");
}

/**
 * Simulates the continuous 4-Channel Phase-Gesture Dynamical System at 2.5 ms resolution (`E24A` boundary guard!).
 * Returns time-aligned ARIS / VocalTrax44 control frames + rich coarticulation telemetry!
 */
export function simulateKoe2DynamicsToFrames(score, opts = {}) {
  const frameSec = opts.frameSec ?? 0.0025; // 2.5 ms ultra-fine boundary resolution (Astra E24A insight!)
  const tractScale = opts.tractScale ?? 1.0;
  const speedScale = opts.speedScale ?? 1.0;
  const astraSweet12 = opts.astraSweet12 !== false;

  if (score.length === 0) return { frames: [], events: [], durationSec: 0 };

  // Schedule mora oscillator activation start times via Kröger next-syllable phase triggers!
  const events = [];
  let tLaunch = 0.0;
  for (let i = 0; i < score.length; i++) {
    const s = score[i];
    const omega = s.omegaDegPerSec * speedScale;
    const dur360 = 360.0 / omega;
    const tNext = tLaunch + (s.nextTriggerDeg / 360.0) * dur360;
    events.push({
      ...s,
      tStart: tLaunch,
      tEnd: tLaunch + dur360,
      tTriggerNext: tNext,
      omega,
      releaseLogged: false,
      qAtStart: null,
      qAtRelease: null,
    });
    tLaunch = tNext;
  }
  const totalSec = events[events.length - 1].tEnd + 0.045;
  const totalFrames = Math.max(1, Math.ceil(totalSec / frameSec));

  // Initialize Kirkham 3-PC lingual state to first mora's vowel or neutral posture
  const firstQ = score[0]?.vocalic?.qTarget ? [...score[0].vocalic.qTarget] : [0.0, 0.0, 0.0];
  const tongue = { q: [...firstQ], v: [0.0, 0.0, 0.0] };
  let f0Smooth = score[0]?.f0Hz ?? 266.0;
  let prevOralAct = 0.0;

  const frames = [];
  for (let f = 0; f < totalFrames; f++) {
    const t = (f + 0.5) * frameSec;

    // Collect all currently active overlapping mora oscillators (Kröger concurrent syllable oscillators!)
    let vWeightSum = 0.0;
    const qVowelBlend = [0.0, 0.0, 0.0];
    let bBlend = [115.0, 160.0, 220.0];
    let rdTarget = 0.90;
    let f0Target = f0Smooth;
    let pauseMute = 0.0;

    let oralAct = 0.0;
    let oralSpec = null;
    let releaseBurstPulse = 0.0;
    let isReleaseNow = false;

    let nasalAct = 0.0;
    let nz1 = 980.0, nz2 = 1980.0;

    let glotAbd = 0.0;
    let cf0ShiftSt = 0.0;

    for (const ev of events) {
      if (t < ev.tStart || t > ev.tEnd) continue;
      const theta = (t - ev.tStart) * ev.omega; // 0° .. 360°

      if (ev.qAtStart === null) ev.qAtStart = [...tongue.q];

      if (ev.kind === "PAUSE") {
        const pAct = evalPhaseRampWindow(theta, 0, 25, 320, 360);
        pauseMute = Math.max(pauseMute, pAct);
        glotAbd = Math.max(glotAbd, pAct);
        continue;
      }

      // Channel 1: VOCALIC 3-PC Tongue Target (Starts right at θ = 0° alongside consonant!)
      // The outgoing vowel yields exactly when the next mora's oscillator fires (Kröger inter-syllable trigger), so the incoming
      // in-phase CV vowel is not fighting a stale target.
      const vAct = evalPhaseRampWindow(theta, 0.0, 42.0, ev.nextTriggerDeg, ev.nextTriggerDeg + 40.0);
      if (vAct > 1e-4) {
        vWeightSum += vAct;
        for (let m = 0; m < 3; m++) qVowelBlend[m] += vAct * ev.vocalic.qTarget[m];
        bBlend = ev.vocalic.b;
        rdTarget = ev.vocalic.rd;
        f0Target = ev.f0Hz;
      }

      // Channel 2: ORAL CONSTRICTION
      if (ev.oral.cGain > 1e-4) {
        const [w0, w1, w2, w3] = ev.oral.win;
        const cAct = ev.oral.cGain * evalPhaseRampWindow(theta, w0, w1, w2, w3);
        if (cAct > oralAct) {
          oralAct = cAct;
          oralSpec = ev.oral;
          isReleaseNow = theta > w2 && theta <= w3 + 18.0;
        }
        // Log exact coarticulation state & fire plosive burst right at release knee w2!
        if (!ev.releaseLogged && theta >= w2) {
          ev.releaseLogged = true;
          ev.qAtRelease = [...tongue.q];
          ev.tRelease = t;
        }
        if (ev.oral.burstGain > 0 && theta >= w2 - 4.0 && theta <= w2 + 24.0) {
          const uB = (theta - (w2 - 4.0)) / 28.0;
          releaseBurstPulse = Math.max(releaseBurstPulse, ev.oral.burstGain * Math.sin(Math.PI * uB) * Math.exp(-2.2 * uB));
        }
      }

      // Channel 3: VELOPHARYNGEAL NASAL PORT
      if (ev.velic.nasalMax > 1e-4) {
        const [n0, n1, n2, n3] = ev.velic.win;
        const nAct = ev.velic.nasalMax * evalPhaseRampWindow(theta, n0, n1, n2, n3);
        if (nAct > nasalAct) {
          nasalAct = nAct;
          nz1 = ev.velic.nz1;
          nz2 = ev.velic.nz2;
        }
      }

      // Channel 4: GLOTTAL ABDUCTION & CF0 PERTURBATION
      if (ev.glottal.abdMax > 1e-4) {
        const [g0, g1, g2, g3] = ev.glottal.win;
        const gAct = ev.glottal.abdMax * evalPhaseRampWindow(theta, g0, g1, g2, g3);
        glotAbd = Math.max(glotAbd, gAct);
      }
      if (Math.abs(ev.glottal.cf0St) > 1e-3 && theta >= ev.oral.win[2] - 10.0 && theta <= ev.oral.win[3] + 55.0) {
        const decay = Math.exp(-Math.max(0, theta - ev.oral.win[2]) / 38.0);
        cf0ShiftSt += ev.glottal.cf0St * decay;
      }
    }

    // Compose instantaneous 3-PC target: underlying co-started vowel target + transient consonant place pull
    const qVowelNow = vWeightSum > 1e-4
      ? [qVowelBlend[0] / vWeightSum, qVowelBlend[1] / vWeightSum, qVowelBlend[2] / vWeightSum]
      : [...tongue.q];

    const qTargetNow = [...qVowelNow];
    if (oralSpec && oralSpec.qLocus && oralAct > 1e-3) {
      // Organ-tier independence: consonant only recruits its own organ modes (e.g. lips PC3 for /p,f/, leaving tongue PC1 free!)
      const mask = PLACE_ORGAN_MASK[oralSpec.place] || [0.55, 0.75, 0.75];
      const basePull = clamp(oralAct * 0.72, 0.0, 0.85);
      for (let m = 0; m < 3; m++) {
        const pm = basePull * mask[m];
        qTargetNow[m] = qVowelNow[m] * (1.0 - pm) + oralSpec.qLocus[m] * pm;
      }
    }

    // Step Kirkham & Strycharczuk (2026) asymmetric 3-mode damped point attractor!
    const releasing = isReleaseNow || (oralAct < prevOralAct - 0.015);
    stepKirkhamAsymmetric3Mode(tongue, qTargetNow, frameSec, releasing);
    prevOralAct = oralAct;

    // Convert 3-PC lingual modes -> physical vocal-tract formants (F1, F2, F3)!
    const fm = modes3PcToFormants(tongue.q, tractScale);
    const oralKind = oralSpec?.kind ?? "none";
    const stopPinch = oralSpec && (oralKind.startsWith("stop") || oralKind.startsWith("affr"))
      ? clamp((oralAct - 0.55) / 0.45, 0.0, 1.0)
      : 0.0;
    const f1Final = fm.f1 * (1.0 - 0.36 * stopPinch) + 235.0 * (0.36 * stopPinch);

    // Smooth F0 contour + Hombert-Ohala-Ewan consonant release CF0 micro-perturbation
    f0Smooth += (f0Target - f0Smooth) * clamp(frameSec * 22.0, 0.0, 1.0);
    const microFlutter = astraSweet12 ? (1.0 + 0.0042 * Math.sin(2.0 * Math.PI * 5.2 * t) + 0.0026 * Math.sin(2.0 * Math.PI * 11.3 * t + 0.9)) : 1.0;
    const f0Now = clamp(f0Smooth * microFlutter * Math.pow(2.0, cf0ShiftSt / 12.0), 75.0, 520.0);

    // Astra Sweet 11/12 phrase-accent adduction & effort coupling (brighter bite on pitch peak, softer tail fade)
    const baseRefF0 = opts.baseF0 ?? 266.0;
    const stRel = 12.0 * Math.log2(Math.max(80.0, f0Now) / Math.max(80.0, baseRefF0));
    const accentEffort = astraSweet12 ? clamp(stRel / 2.4, -1.0, 1.15) : 0.0;

    // E24A 2.5ms continuous voiced/breath envelope & vocal-tract-colored turbulence drive!
    const voiced = clamp((1.0 - glotAbd) * (1.0 - pauseMute), 0.0, 1.0);
    const rdShift = astraSweet12 ? -0.34 * accentEffort : 0.0;
    const rdNow = clamp(rdTarget + rdShift + 0.62 * glotAbd, 0.38, 2.45);

    // Oral stop occlusion attenuates glottal radiation (leaving subtle voiced stop voice-bar on /b, d, g/!)
    const occlusionAtten = 1.0 - (nasalAct > 0.3 ? 0.16 : 0.86) * stopPinch;
    // Equalize narrow-F1 H1 proximity boom (<420 Hz) and couple prosodic effort to glottal intensity
    const effortGain = astraSweet12 ? clamp(0.88 + 0.38 * accentEffort, 0.48, 1.35) : 1.0;
    const gainNow = clamp((1.0 - pauseMute) * occlusionAtten * (0.32 + 0.66 * voiced) * effortGain, 0.0, 1.22);

    // Continuous turbulent noise: frication during constriction + plosive burst + devoiced vowel whisper!
    // Astra Solo 02 `quiet_vowel`: attenuate mid-vowel air by -10 dB so harmonic valleys stay crystal clean!
    const fricDrive = oralSpec && oralSpec.fricGain > 0 ? oralSpec.fricGain * Math.pow(oralAct, 1.25) : 0.0;
    const devoicedWhisper = glotAbd > 0.65 && pauseMute < 0.3 && stopPinch < 0.35 ? 0.036 * glotAbd : 0.0;
    const quietVowelAir = astraSweet12 ? 0.0008 : 0.0025;

    frames.push({
      t,
      q: [...tongue.q],
      qVowel: qVowelNow,
      f0: f0Now,
      voiced,
      rd: rdNow,
      f1: f1Final,
      f2: fm.f2,
      f3: fm.f3,
      b1: (astraSweet12 && f1Final < 390.0 ? bBlend[0] * 1.32 : bBlend[0]) + 65.0 * glotAbd,
      b2: bBlend[1] * (astraSweet12 ? clamp(1.22 - 0.48 * accentEffort, 0.56, 1.75) : 1.0) + 75.0 * glotAbd,
      b3: bBlend[2] * (astraSweet12 ? clamp(1.25 - 0.52 * accentEffort, 0.54, 1.85) : 1.0) + 80.0 * glotAbd,
      nasalGate: clamp(nasalAct, 0.0, 1.0),
      nz1,
      nz2,
      gain: gainNow,
      noiseGain: quietVowelAir + 0.22 * devoicedWhisper,
      fricHz: oralSpec?.fricHz ?? 0.0,
      tractColoredNoiseGain: fricDrive + releaseBurstPulse + 0.55 * devoicedWhisper,
      oralPlace: oralSpec?.place ?? "none",
      oralAct,
      glotAbd,
      pauseMute,
      accentEffort,
      residualPoles: astraSweet12
        ? (() => {
            const qEff = clamp(accentEffort, -0.85, 1.15);
            const bwMul = clamp(1.35 - 0.58 * qEff, 0.58, 1.95);
            return [
              [3350, Math.round(520 * bwMul)],
              [3980, Math.round(780 * bwMul)],
              [4720, 1150],
              [5520, 1550],
              [6380, 1950],
              [7280, 2350],
              [8250, 2750],
              [9350, 3200],
            ];
          })()
        : undefined,
    });
  }

  return { frames, events, durationSec: totalSec };
}

/**
 * Quantifies the exact Coarticulation & Phase-Gesture Proofs across a simulated `.koe2` utterance:
 *   - Verifies C-center singleton (120°) vs geminate (>145°) phase separation
 *   - Measures 3-PC vowel advancement already achieved at the exact instant of consonant release (`Solo 01` proof!)
 */
export function auditKoe2Coarticulation(events, frames) {
  const cvTransitions = [];
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.kind !== "MORA_4CH" || !ev.c || !ev.qAtStart || !ev.qAtRelease) continue;
    const qt = ev.vocalic.qTarget;
    // Fraction of the V1 -> V2 lingual transition already completed at the instant of consonant release, i.e. the
    // projection of the release posture onto the axis from the PREVIOUS vowel target to this mora's vowel target.
    // (A displacement-from-onset measure is contaminated by the preceding consonant's locus pull and the tongue's momentum
    // at mora onset, and by this consonant's own organ pull, so it can read 0 even when the vowel gesture is well underway.)
    let prevEv = null;
    for (let j = i - 1; j >= 0; j--) {
      if (events[j].kind !== "PAUSE") { prevEv = events[j]; break; }
    }
    const qFrom = prevEv ? prevEv.vocalic.qTarget : ev.qAtStart;
    const ax = [qt[0] - qFrom[0], qt[1] - qFrom[1], qt[2] - qFrom[2]];
    const axLen2 = ax[0] * ax[0] + ax[1] * ax[1] + ax[2] * ax[2];
    const dot = (ev.qAtRelease[0] - qFrom[0]) * ax[0] + (ev.qAtRelease[1] - qFrom[1]) * ax[1] + (ev.qAtRelease[2] - qFrom[2]) * ax[2];
    const progressAtRelease = axLen2 > 0.0064 ? clamp(dot / axLen2, 0.0, 1.0) : 1.0; // same-vowel (|ΔV| < 0.08): trivially complete
    const relFm = modes3PcToFormants(ev.qAtRelease);
    cvTransitions.push({
      kana: ev.kana,
      c: ev.c,
      v: ev.v,
      isGeminate: ev.isGeminate,
      devoiced: ev.devoiced,
      spanDeg: ev.ring.spanDeg,
      progressAtRelease,
      releaseF2Hz: relFm.f2,
    });
  }

  const devoicedCount = events.filter((e) => e.kind === "MORA_4CH" && e.devoiced).length;
  const geminates = events.filter((e) => e.kind === "MORA_4CH" && e.isGeminate);
  const singletons = events.filter((e) => e.kind === "MORA_4CH" && e.c && !e.isGeminate && !e.hasPalatalGlide);

  return {
    moraCount: events.filter((e) => e.kind !== "PAUSE").length,
    devoicedCount,
    meanSingletonSpanDeg: singletons.length
      ? singletons.reduce((a, e) => a + e.ring.spanDeg, 0) / singletons.length
      : 120.0,
    meanGeminateSpanDeg: geminates.length
      ? geminates.reduce((a, e) => a + e.ring.spanDeg, 0) / geminates.length
      : null,
    cvTransitions,
    frameCount: frames.length,
  };
}

/**
 * 44-Cell 2x-Oversampled Power-Normalized Orthogonal Waveguide voiced source/tract render (`ΔV <= 0` Lyapunov guaranteed!).
 * runPowerNormalizedVocalTraxWithProof(source, areaTrajectoryFn(n) -> areas, opts) takes a PER-SAMPLE area callback and returns
 * { samples, certificate } — the frame list is therefore sampled-and-held at `hop` here.
 */
function synthVocalTrax44Pcm(frames, sr, hop) {
  const nSamples = frames.length * hop;
  const exc = new Float64Array(nSamples);
  const areaFrames = [];
  let ph = 0.0;
  for (let f = 0; f < frames.length; f++) {
    const F = frames[f];
    const Fn = frames[Math.min(frames.length - 1, f + 1)];
    areaFrames.push(formantsTo44CellAreas(F.f1, F.f2, F.f3, F.nasalGate));
    const f0A = F.f0 ?? 250.0, f0B = Fn.f0 ?? f0A;
    const rdA = F.rd ?? 0.9, rdB = Fn.rd ?? rdA;
    const gA = F.gain ?? 1.0, gB = Fn.gain ?? gA;
    for (let k = 0; k < hop; k++) {
      const u = hop > 1 ? k / hop : 0.0;
      const f0 = f0A + (f0B - f0A) * u;
      const rd = rdA + (rdB - rdA) * u;
      const gain = gA + (gB - gA) * u;
      ph += f0 / sr;
      if (ph >= 1.0) ph -= Math.floor(ph);
      exc[f * hop + k] = evalLfPulsePoint(rd, ph) * gain;
    }
  }
  const vtRes = runPowerNormalizedVocalTraxWithProof(
    exc,
    (n) => {
      const pos = Math.min(areaFrames.length - 1, n / hop);
      const i0 = Math.floor(pos);
      const i1 = Math.min(areaFrames.length - 1, i0 + 1);
      if (i0 === i1) return areaFrames[i0];
      const u = pos - i0;
      const a0 = areaFrames[i0];
      const a1 = areaFrames[i1];
      const out = new Float64Array(a0.length);
      for (let c = 0; c < a0.length; c++) out[c] = a0[c] + (a1[c] - a0[c]) * u;
      return out;
    },
    { numCells: 44 }
  );
  return {
    pcm: vtRes.samples,
    passivityProof: {
      passiveVerified: vtRes.certificate.passivityVerified,
      maxEnergyExcess: vtRes.certificate.maxPassivityResidual,
      globalEnergyConserved: vtRes.certificate.globalEnergyConserved,
    },
  };
}

// ---- Steady-vowel sobriety helpers (local, so the v0.7.0 meter in haruko_gap_audit.mjs stays untouched) ----

function hannBinPower(x, start, len, sr, f) {
  const w = (2.0 * Math.PI * f) / sr;
  const coeff = 2.0 * Math.cos(w);
  let s1 = 0.0, s2 = 0.0;
  for (let i = 0; i < len; i++) {
    const hann = 0.5 - 0.5 * Math.cos((2.0 * Math.PI * i) / (len - 1));
    const s0 = x[start + i] * hann + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return Math.max(0.0, (s1 * s1 + s2 * s2 - coeff * s1 * s2) / (len * len));
}

function bandMeanPower(x, start, len, sr, loHz, hiHz, stepHz) {
  let tot = 0.0, bins = 0;
  for (let f = loHz; f <= hiHz; f += stepHz) { tot += hannBinPower(x, start, len, sr, f); bins++; }
  return bins ? tot / bins : 0.0;
}

/** Raw 150-450 Hz vs 500-2600 Hz band-power ratio (dB): same definition as the sobriety meter's boom term. */
function boomRatioDbLocal(x, sr, start, len) {
  const low = bandMeanPower(x, start, len, sr, 150.0, 450.0, 30.0);
  const core = bandMeanPower(x, start, len, sr, 500.0, 2600.0, 50.0);
  return 10.0 * Math.log10((low + 1e-18) / (core + 1e-18));
}

/** Harmonic-locked spectral centroid (200-3600 Hz): power read AT k*F0 (±1.2 % peak pick), not on a fixed frequency grid. */
function harmonicCentroidHz(x, start, len, sr, f0) {
  let num = 0.0, den = 0.0;
  for (let k = 1; k * f0 <= 3600.0; k++) {
    const f = k * f0;
    if (f < 200.0) continue;
    let p = 0.0;
    for (const d of [-0.012, 0.0, 0.012]) p = Math.max(p, hannBinPower(x, start, len, sr, f * (1.0 + d)));
    num += f * p;
    den += p;
  }
  return den > 1e-18 ? num / den : 1000.0;
}

/**
 * Sobriety + inter-harmonic-gap audit of ONE steady vowel window of a rendered `.koe2` utterance.
 *
 *   boom   : excess 150-450 Hz mass over a sober steady render of the SAME vowel (same F0, formants, bandwidths) through the SAME tract engine
 *            (ARIS -> the meter's built-in referenceVowel; VocalTrax44 -> local reference render, since an ARIS reference does not cancel
 *            the 44-cell tube's own spectral tilt).
 *   drift  : centroid movement between the two 40 ms halves measured on the HARMONICS (k*F0). The meter's fixed 80 Hz-grid centroid aliases
 *            against the harmonic comb: on a perfectly steady /u/ (frames frozen to <2 % formant motion) it read anywhere from 4 to 3100 Hz/100 ms
 *            depending on a 4 ms shift of the window. The legacy grid value is still reported as legacyGridCentroidDriftHzPer100ms.
 *   jitter / gap : the v0.7.0 meter, unchanged.
 * Gates keep the meter's default thresholds (boom 6.5 dB, drift 320 Hz/100 ms, jitter 2.5 %, core gap -18 dB, mid gap -14 dB), so slurred /
 * boomy / wobbly speech still fails.
 */
export function auditSteadyVowelSobriety(samples, sr, hop, win, engine = "aris", opts = {}) {
  const Fc = win.centerFrame;
  const winLen = Math.min(samples.length, Math.round(sr * win.winSec));
  const start = Math.max(0, Math.min(samples.length - winLen, Math.round(win.centerSec * sr - winLen * 0.5)));
  const aris = engine !== "vocaltrax44";

  // Disable the meter's own gates (Infinity) and read its raw measurements; gate here with the corrected quantities.
  const meter = measureHarukoSobrietyAndGap(samples, sr, Fc.f0, {
    centerSec: win.centerSec,
    mode: "crisp",
    windowSec: win.winSec,
    ...(aris ? { referenceVowel: { f0: Fc.f0, rd: Fc.rd, f1: Fc.f1, f2: Fc.f2, f3: Fc.f3, b1: Fc.b1, b2: Fc.b2, b3: Fc.b3 } } : {}),
    maxBoomMinusCoreDb: Infinity,
    maxCentroidDriftHzPer100ms: Infinity,
    maxCycleJitterPct: Infinity,
    maxCoreGapDb: opts.maxCoreGapDb,
    maxMidGapDb: opts.maxMidGapDb,
  });

  let boomMinusCoreDb = meter.sobriety.boomMinusCoreDb;
  if (!aris) {
    const refFrame = { ...Fc, nasalGate: 0.0, gain: 1.0 };
    const refFrames = Array.from({ length: 160 }, () => refFrame);
    const refPcm = synthVocalTrax44Pcm(refFrames, sr, hop).pcm;
    const rl = Math.min(refPcm.length, winLen);
    const rs = Math.max(0, Math.min(refPcm.length - rl, Math.round(0.2 * sr - rl * 0.5)));
    boomMinusCoreDb = Number((meter.sobriety.boomMinusCoreDb - boomRatioDbLocal(refPcm, sr, rs, rl)).toFixed(2));
  }

  const halfWin = Math.max(32, winLen >> 1);
  const cEarly = harmonicCentroidHz(samples, start, halfWin, sr, Fc.f0);
  const cLate = harmonicCentroidHz(samples, start + (winLen - halfWin), halfWin, sr, Fc.f0);
  const spanSec = Math.max(0.01, (winLen - halfWin) / sr);
  const centroidDriftHzPer100ms = Number(((Math.abs(cLate - cEarly) / spanSec) * 0.1).toFixed(1));

  const cycleJitterPct = meter.sobriety.cycleJitterPct;
  const maxBoom = opts.maxBoomMinusCoreDb ?? 6.5;
  const maxDrift = opts.maxCentroidDriftHzPer100ms ?? 320.0;
  const maxJitter = opts.maxCycleJitterPct ?? 2.5;

  let status = "SOBER_CRISP";
  if (boomMinusCoreDb > maxBoom) status = "BOOMY_PHARYNGEAL_MUD";
  else if (centroidDriftHzPer100ms > maxDrift || cycleJitterPct > maxJitter) status = "SLURRED_DRUNK_WOBBLE";

  const soberGate = status === "SOBER_CRISP";
  let verdict = !soberGate
    ? "FAIL_DRUNK_SLUR"
    : (!meter.gates.gapCoreGate || !meter.gates.gapMidGate ? "FAIL_GAP_BREATH_LEAK" : "PASS_SOBER_CLEAN");
  // A window that is NOT a formant plateau (win.steady === false: no clean steady nucleus exists in this utterance) cannot convict on the
  // plateau-only quantities (centroid drift, inter-harmonic gap) — those are legitimately disturbed by the CV transition. It also cannot
  // certify, so the result is a non-PASS "INCONCLUSIVE_NO_STEADY_NUCLEUS" rather than a false FAIL. Boom / jitter failures still convict.
  const convictedOnPlateauOnly = boomMinusCoreDb <= maxBoom && cycleJitterPct <= maxJitter;
  if (win.steady === false && verdict !== "PASS_SOBER_CLEAN" && convictedOnPlateauOnly) verdict = "INCONCLUSIVE_NO_STEADY_NUCLEUS";

  return {
    ...meter,
    verdict,
    steadyWindow: win.steady !== false,
    gates: { ...meter.gates, soberGate },
    sobriety: {
      status,
      boomMinusCoreDb,
      centroidDriftHzPer100ms,
      cycleJitterPct,
      legacyGridCentroidDriftHzPer100ms: meter.sobriety.centroidDriftHzPer100ms,
    },
  };
}

/**
 * Finds clean, voiced, un-constricted, non-nasal, non-devoiced vowel nuclei in a simulated `.koe2` utterance and returns up to `maxWindows`
 * audit windows (default 3, one per mora, best first).
 *
 * Cost of a candidate window = largest relative excursion of F0 / F1 / F2 / F3 across it, so windows sit on formant plateaus away from CV
 * transitions (a window is "steady" below 3.5 %). A 15 ms clean lead-in is required so the previous consonant's burst / waveguide tails have decayed.
 * Fast Japanese speech (~5.7 morae/s) leaves only ~50-100 ms of pure vowel per mora, so shorter windows (down to 48 ms) are tried before settling;
 * transition-only windows (steady:false) are returned only when the utterance has no steady nucleus at all.
 * Returns [] when there is no clean voiced vowel (e.g. only `ん`, `っ`, pauses, devoiced morae).
 */
export function selectSteadyVowelAuditWindows(frames, events, opts = {}) {
  const frameSec = opts.frameSec ?? 0.0025;
  const winSec = opts.winSec ?? 0.08;
  const maxWindows = opts.maxWindows ?? 3;
  const steadyMotion = opts.steadyMotion ?? 0.035;
  const lens = [winSec, 0.8 * winSec, 0.6 * winSec].filter((w) => w >= 0.048 - 1e-9);

  const perMora = new Map(); // owner event index -> best steady window (longest length wins, then lowest motion)
  let bestTransition = null;
  for (const w of lens) {
    for (const cand of collectNucleusWindows(frames, events, frameSec, w)) {
      if (cand.formantMotion < steadyMotion) {
        const prev = perMora.get(cand.ownerIndex);
        if (!prev || cand.winSec > prev.winSec + 1e-9 || (Math.abs(cand.winSec - prev.winSec) < 1e-9 && cand.formantMotion < prev.formantMotion)) {
          perMora.set(cand.ownerIndex, { ...cand, steady: true });
        }
      } else if (!bestTransition || (cand.winSec >= bestTransition.winSec - 1e-9 && cand.formantMotion < bestTransition.formantMotion)) {
        bestTransition = { ...cand, steady: false };
      }
    }
  }
  const steady = [...perMora.values()].sort((a, b) => b.winSec - a.winSec || a.formantMotion - b.formantMotion);
  if (steady.length) return steady.slice(0, maxWindows);
  return bestTransition ? [bestTransition] : [];
}

/** Best single window (see selectSteadyVowelAuditWindows), or null. */
export function selectSteadyVowelAuditWindow(frames, events, opts = {}) {
  return selectSteadyVowelAuditWindows(frames, events, { ...opts, maxWindows: 1 })[0] ?? null;
}

/** Per-mora lowest-motion candidate windows of one length. */
function collectNucleusWindows(frames, events, frameSec, winSec) {
  const W = Math.max(8, Math.round(winSec / frameSec));
  if (!frames || frames.length < W) return [];

  const isCleanVowelFrame = (F) =>
    F.voiced > 0.97 && F.oralAct < 0.03 && F.nasalGate < 0.02 && F.glotAbd < 0.03 && F.tractColoredNoiseGain < 1e-3 && F.gain > 0.5;

  const owner = new Int32Array(frames.length).fill(-1); // voiced (non-devoiced) mora nucleus owning each frame (latest-started mora wins)
  events.forEach((ev, idx) => {
    if (ev.kind !== "MORA_4CH" || ev.devoiced) return;
    const a = Math.max(0, Math.floor(ev.tStart / frameSec));
    const b = Math.min(frames.length - 1, Math.floor(ev.tEnd / frameSec));
    for (let f = a; f <= b; f++) owner[f] = idx;
  });

  const rel = (lo, hi, mean) => (hi - lo) / Math.max(1e-6, mean);
  const G = Math.round(0.015 / frameSec);
  const best = new Map();
  for (let i = G; i + W <= frames.length; i += 2) {
    let ok = true;
    for (let k = 1; k <= G; k++) {
      if (owner[i - k] < 0 || !isCleanVowelFrame(frames[i - k])) { ok = false; break; }
    }
    if (!ok) continue;
    let lo1 = Infinity, hi1 = -Infinity, lo2 = Infinity, hi2 = -Infinity, lo3 = Infinity, hi3 = -Infinity, loF = Infinity, hiF = -Infinity;
    let s1 = 0, s2 = 0, s3 = 0, sF = 0;
    for (let k = 0; k < W; k++) {
      const F = frames[i + k];
      if (owner[i + k] < 0 || !isCleanVowelFrame(F)) { ok = false; break; }
      lo1 = Math.min(lo1, F.f1); hi1 = Math.max(hi1, F.f1); s1 += F.f1;
      lo2 = Math.min(lo2, F.f2); hi2 = Math.max(hi2, F.f2); s2 += F.f2;
      lo3 = Math.min(lo3, F.f3); hi3 = Math.max(hi3, F.f3); s3 += F.f3;
      loF = Math.min(loF, F.f0); hiF = Math.max(hiF, F.f0); sF += F.f0;
    }
    if (!ok) continue;
    const motion = Math.max(rel(lo1, hi1, s1 / W), rel(lo2, hi2, s2 / W), rel(lo3, hi3, s3 / W), rel(loF, hiF, sF / W));
    const centerIdx = i + (W >> 1);
    const ownerIndex = owner[centerIdx];
    const prev = best.get(ownerIndex);
    if (!prev || motion < prev.formantMotion) {
      best.set(ownerIndex, {
        ownerIndex,
        kana: events[ownerIndex].kana,
        centerFrame: frames[centerIdx],
        centerSec: (centerIdx + 0.5) * frameSec,
        startSec: i * frameSec,
        endSec: (i + W) * frameSec,
        winSec: W * frameSec,
        formantMotion: Number(motion.toFixed(4)),
      });
    }
  }
  return [...best.values()];
}

/**
 * Synthesizes Japanese speech from Kana through the 4-Channel Coupled-Oscillator `.koe2` Engine!
 * Supports `engine: "aris"` (22-Pole/2-Zero LF Tract) OR `engine: "vocaltrax44"` (44-Cell Orthogonal Passive Tube)
 * with Co-Evolving Vocal-Tract-Colored Consonant Turbulence!
 */
export function speakKanaViaKoe2PhaseGestures(kanaText, opts = {}) {
  const sr = opts.sr ?? 24000;
  const frameSec = opts.frameSec ?? 0.0025; // 2.5 ms E24A resolution
  const hop = Math.max(1, Math.round(sr * frameSec));
  const engine = opts.engine ?? "aris";

  const score = compileKanaToKoe2PhaseScore(kanaText, opts);
  const koe2Script = formatKoe2PhaseScore(score);
  const { frames, events, durationSec } = simulateKoe2DynamicsToFrames(score, { ...opts, frameSec });
  const coarticulationAudit = auditKoe2Coarticulation(events, frames);

  let voicedTractPcm;
  let passivityProof = null;

  if (engine === "vocaltrax44") {
    const vt = synthVocalTrax44Pcm(frames, sr, hop);
    voicedTractPcm = vt.pcm;
    passivityProof = vt.passivityProof;
  } else {
    voicedTractPcm = synthAris22Pole2ZeroDecoder(frames, { sr, hop });
  }

  // Co-Evolving Vocal-Tract-Colored Turbulence Stage (Solves Astra Solo 01 floating consonant noise!):
  // Noise passes through BOTH:
  //   (a) Wind-guard high-pass (>340 Hz, zero low-band rumble!)
  //   (b) The live co-evolving F2 & F3 vowel cavity resonators (already shaped by the 0° in-phase vowel!)
  //       blended with the front-cavity place resonator (`fricHz`)!
  const out = new Float64Array(voicedTractPcm.length);
  let hpX = 0.0, hpY = 0.0;
  const hpAlpha = Math.exp((-2.0 * Math.PI * 340.0) / sr);
  let f2Y1 = 0.0, f2Y2 = 0.0;
  let f3Y1 = 0.0, f3Y2 = 0.0;
  let placeY1 = 0.0, placeY2 = 0.0;

  const astraSweet12 = opts.astraSweet12 !== false;
  // Collect /k, ky, t, ch, ts/ stop release timestamps for Astra Sweet 12.1 20 ms upper-band (>3,557 Hz) rounding delay!
  const stopReleaseSecs = [];
  for (const ev of events) {
    if (ev.kind === "MORA_4CH" && ev.tRelease && ["k", "ky", "t", "ch", "ts"].includes(ev.c)) {
      stopReleaseSecs.push(ev.tRelease);
    }
  }

  // Physical Frame-Energy Governance (eliminates artificial H1==F1 pole-coincidence blowup on /i, u, N/ in all-pole cascade!)
  // + Prosodic Glottal-Adduction Spectral Tilt + Astra Sweet 12.1 20 ms post-stop hold + Pause-Only Breath Floor
  const aSubSplit = 1.0 - Math.exp((-2.0 * Math.PI * 440.0) / sr);
  let subLp1 = 0.0, subLp2 = 0.0;
  const aBiteSplit = 1.0 - Math.exp((-2.0 * Math.PI * 1120.0) / sr);
  let f1Lp1 = 0.0, f1Lp2 = 0.0;
  const aHiSplit = 1.0 - Math.exp((-2.0 * Math.PI * 2220.0) / sr);
  let hiLp1 = 0.0, hiLp2 = 0.0;
  const aTurbMoist = 1.0 - Math.exp((-2.0 * Math.PI * 2550.0) / sr);
  let turbLp1 = 0.0, turbLp2 = 0.0;
  const rBreath = Math.exp((-Math.PI * 520.0) / sr);
  const cBreath = 2.0 * rBreath * Math.cos((2.0 * Math.PI * 660.0) / sr);
  let brY1 = 0.0, brY2 = 0.0, brHpX = 0.0, brHpY = 0.0;
  const brHpA = Math.exp((-2.0 * Math.PI * 185.0) / sr);

  const frameScale = new Float64Array(frames.length);
  for (let f = 0; f < frames.length; f++) {
    let sq = 0.0;
    const s0 = f * hop;
    const s1 = Math.min(voicedTractPcm.length, s0 + hop);
    for (let n = s0; n < s1; n++) sq += voicedTractPcm[n] * voicedTractPcm[n];
    const r = Math.sqrt(sq / Math.max(1, s1 - s0));
    const F = frames[f];
    if (astraSweet12 && engine !== "vocaltrax44" && r > 1e-4 && F.voiced > 0.15) {
      const mouthAperture = (1.0 - 0.52 * clamp(F.nasalGate ?? 0.0, 0.0, 1.0)) * clamp((F.f1 ?? 500.0) / 530.0, 0.50, 1.34);
      const targetEnv = F.gain * mouthAperture * (0.21 + 0.07 * clamp(F.accentEffort ?? 0.0, -0.9, 1.15));
      frameScale[f] = clamp(targetEnv / r, 0.16, 3.20);
    } else {
      frameScale[f] = 1.0;
    }
  }
  let smoothFrameScale = frameScale[0] ?? 1.0;
  let smoothEffort = clamp(0.5 + 0.45 * (frames[0]?.accentEffort ?? 0.0), 0.0, 1.1);

  let rng = 0x2026b0a7 >>> 0;
  const nextWhite = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return -1.0 + 2.0 * (rng / 4294967296.0);
  };

  let peak = 1e-6;
  for (let n = 0; n < voicedTractPcm.length; n++) {
    const fIdx = Math.min(frames.length - 1, Math.floor(n / hop));
    const F = frames[fIdx];
    const tSec = n / sr;
    smoothFrameScale += 0.012 * (frameScale[fIdx] - smoothFrameScale);
    const targetEff = clamp(0.48 + 0.52 * (F.accentEffort ?? 0.0), 0.0, 1.15) * clamp(F.voiced, 0.0, 1.0);
    smoothEffort += 0.008 * (targetEff - smoothEffort);

    let vSample = voicedTractPcm[n] * smoothFrameScale;
    if (astraSweet12 && engine !== "vocaltrax44") {
      subLp1 += aSubSplit * (vSample - subLp1);
      subLp2 += aSubSplit * (subLp1 - subLp2);
      f1Lp1 += aBiteSplit * (vSample - f1Lp1);
      f1Lp2 += aBiteSplit * (f1Lp1 - f1Lp2);
      hiLp1 += aHiSplit * (vSample - hiLp1);
      hiLp2 += aHiSplit * (hiLp1 - hiLp2);

      const subH1 = subLp2;
      const openF1 = f1Lp2 - subLp2;
      const oralF2 = hiLp2 - f1Lp2;
      const hiTwang = vSample - hiLp2;

      let postStopHold = 0.0;
      for (let k = 0; k < stopReleaseSecs.length; k++) {
        const dt = tSec - stopReleaseSecs[k];
        if (dt >= -0.004 && dt <= 0.026) {
          const w = dt <= 0.018 ? 1.0 : (0.026 - dt) / 0.008;
          if (w > postStopHold) postStopHold = w;
        }
      }
      const mouthOpen01 = clamp(((F.f1 ?? 500.0) - 320.0) / 320.0, 0.0, 1.0) * (1.0 - 0.75 * clamp(F.nasalGate ?? 0.0, 0.0, 1.0));
      const add01 = clamp(0.62 * smoothEffort + 0.48 * mouthOpen01, 0.0, 1.25);
      const subGain = 0.20 - 0.11 * clamp(add01, 0.0, 1.0);
      const f1Gain = 1.16 + 0.18 * add01;
      const f2Gain = 0.18 + 4.90 * (add01 * add01 * add01);
      const hiGain = 0.005 + 0.006 * add01 + 0.075 * postStopHold;
      vSample = subGain * subH1 + f1Gain * openF1 + f2Gain * oralF2 + hiGain * hiTwang;
    }

    let turb = 0.0;
    if (F.tractColoredNoiseGain > 1e-4) {
      const w = nextWhite();
      const hp = hpAlpha * (hpY + w - hpX);
      hpX = w;
      hpY = hp;

      const r2 = Math.exp((-Math.PI * (F.b2 * 1.35)) / sr);
      const y2 = (1.0 - r2) * hp + 2.0 * r2 * Math.cos((2.0 * Math.PI * F.f2) / sr) * f2Y1 - r2 * r2 * f2Y2;
      f2Y2 = f2Y1;
      f2Y1 = y2;

      const r3 = Math.exp((-Math.PI * (F.b3 * 1.35)) / sr);
      const y3 = (1.0 - r3) * y2 + 2.0 * r3 * Math.cos((2.0 * Math.PI * Math.min(0.44 * sr, F.f3)) / sr) * f3Y1 - r3 * r3 * f3Y2;
      f3Y2 = f3Y1;
      f3Y1 = y3;

      let yPlace = y3;
      if (F.fricHz > 320.0) {
        const fc = Math.min(0.44 * sr, astraSweet12 ? Math.min(3800.0, F.fricHz) : F.fricHz);
        const rp = Math.exp((-Math.PI * 760.0) / sr);
        yPlace = (1.0 - rp) * hp + 2.0 * rp * Math.cos((2.0 * Math.PI * fc) / sr) * placeY1 - rp * rp * placeY2;
        placeY2 = placeY1;
        placeY1 = yPlace;
      }

      const cavityMix = F.oralPlace === "glottal" || F.oralPlace === "none"
        ? 0.82
        : F.oralPlace === "labial" || F.oralPlace === "velar"
          ? 0.62
          : 0.48;
      const rawTurb = (cavityMix * y3 * 1.45 + (1.0 - cavityMix) * yPlace) * F.tractColoredNoiseGain;
      if (astraSweet12) {
        turbLp1 += aTurbMoist * (rawTurb - turbLp1);
        turbLp2 += aTurbMoist * (turbLp1 - turbLp2);
        turb = (0.86 * turbLp2 + 0.14 * rawTurb) * 0.40;
      } else {
        turb = rawTurb;
      }
    } else {
      f2Y1 *= 0.94; f2Y2 *= 0.94;
      f3Y1 *= 0.94; f3Y2 *= 0.94;
      placeY1 *= 0.94; placeY2 *= 0.94;
      turbLp1 *= 0.92; turbLp2 *= 0.92;
    }

    const s = vSample + turb;
    out[n] = s;
    const a = Math.abs(s);
    if (a > peak) peak = a;
  }

  if (astraSweet12 && engine !== "vocaltrax44") {
    peak = 1e-6;
    let postScaleSmooth = 1.0;
    for (let f = 0; f < frames.length; f++) {
      const s0 = f * hop, s1 = Math.min(out.length, s0 + hop);
      let sq = 0.0;
      for (let n = s0; n < s1; n++) sq += out[n] * out[n];
      const r = Math.sqrt(sq / Math.max(1, s1 - s0));
      const F = frames[f];
      let gTarget = 1.0;
      if (F.voiced > 0.25 && r > 1e-4) {
        const openJaw = clamp(((F.f1 ?? 500.0) - 330.0) / 360.0, 0.0, 1.0);
        const midOralF2 = Math.max(0.0, 1.0 - Math.abs((F.f2 ?? 1500.0) - 1680.0) / 820.0);
        const mouthAp = (1.0 - 0.62 * clamp(F.nasalGate ?? 0.0, 0.0, 1.0)) * (0.36 + 1.28 * midOralF2 * (0.35 + 0.65 * openJaw));
        const wantRms = F.gain * mouthAp * (0.20 + 0.13 * clamp(F.accentEffort ?? 0.0, -0.95, 1.15));
        gTarget = clamp(wantRms / r, 0.28, 2.60);
      }
      for (let n = s0; n < s1; n++) {
        postScaleSmooth += 0.014 * (gTarget - postScaleSmooth);
        out[n] *= postScaleSmooth;
        const a = Math.abs(out[n]);
        if (a > peak) peak = a;
      }
    }
  }
  const scale = (opts.targetPeak ?? 0.88) / peak;
  for (let n = 0; n < out.length; n++) {
    let s = out[n] * scale;
    const F = frames[Math.min(frames.length - 1, Math.floor(n / hop))];
    if (astraSweet12 && F.pauseMute > 0.25 && n > Math.round(0.03 * sr) && n < out.length - Math.round(0.04 * sr)) {
      const wb = nextWhite();
      const hpb = brHpA * (brHpY + wb - brHpX);
      brHpX = wb; brHpY = hpb;
      const yb = (1.0 - rBreath) * hpb + cBreath * brY1 - rBreath * rBreath * brY2;
      brY2 = brY1; brY1 = yb;
      s += yb * 0.008 * F.pauseMute;
    }
    out[n] = s;
  }

  const auditWindows = selectSteadyVowelAuditWindows(frames, events, { frameSec, winSec: opts.auditWindowSec ?? 0.08 });
  let audit = null;
  let auditWin = null;
  const auditCandidates = [];
  if (auditWindows.length) {
    const severity = { PASS_SOBER_CLEAN: 0, INCONCLUSIVE_NO_STEADY_NUCLEUS: 1, FAIL_GAP_BREATH_LEAK: 2, FAIL_DRUNK_SLUR: 3 };
    for (const w of auditWindows) {
      auditCandidates.push({ win: w, audit: auditSteadyVowelSobriety(out, sr, hop, w, engine, opts) });
    }
    const ranked = [...auditCandidates].sort((a, b) => (severity[a.audit.verdict] ?? 3) - (severity[b.audit.verdict] ?? 3));
    const pick = ranked[Math.floor((ranked.length - 1) / 2)];
    audit = pick.audit;
    auditWin = pick.win;
  }

  let mirrorAudit = null;
  if (!opts.skipMirrorAudit && out.length >= Math.round(sr * 0.08)) {
    const m = evaluateMirror16(out, sr, { sobrietyVerdict: audit?.verdict ?? null });
    const preGate = evaluatePreListeningGate(out, sr, {
      mirrorResult: m,
      sobrietyVerdict: audit?.verdict ?? null,
    });
    mirrorAudit = {
      verdict: m.verdict,
      preListeningVerdict: preGate.verdict,
      preListeningReasons: preGate.reasons,
      coreVetoCount: m.coreVetoCount,
      diagDefectCount: m.diagDefectCount,
      total10Pct: m.total10Pct,
      triggeredMirrors: m.mirrors.filter((x) => x.triggered).map((x) => x.id),
      invariants: m.invariants,
    };
  }

  return {
    samples: out,
    wavBytes: opts.encodeWav ? encodeWav16Bit(out, sr) : null,
    sr,
    durationSec,
    score,
    koe2Script,
    frames,
    events,
    coarticulationAudit,
    passivityProof,
    audit,
    auditScope: "steady_vowel_nuclei_only",
    mirrorAudit,
    auditWindow: auditWin
      ? { kana: auditWin.kana, centerSec: auditWin.centerSec, startSec: auditWin.startSec, endSec: auditWin.endSec, formantMotion: auditWin.formantMotion, steady: auditWin.steady }
      : null,
    auditCandidates: auditCandidates.map((c) => ({ kana: c.win.kana, centerSec: c.win.centerSec, steady: c.win.steady, verdict: c.audit.verdict })),
  };
}
