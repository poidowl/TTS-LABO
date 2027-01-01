/**
 * One decision on observed signal defects. The eight historical profiles
 * remain available for comparison, including their original thresholds.
 * PASS_ALL_GATES is the existing API spelling, not a style or MOS score.
 */
import { evaluateMimi01 } from "./mimi_audit.mjs";
import { measureVowelSobriety, measureFlightVowelSvd } from "./vowel_svd_flight.mjs";
import { measureCrossBandLink1D } from "./cross_band_link.mjs";
import { measureAirCaress1D } from "./air_caress.mjs";
import { evaluateMirror16 } from "./mirror_audit.mjs";
import { evaluateYataEarFalsifiers } from "./yata_ear_bridge.mjs";

export const UNIFIED_GATE_DEFAULTS = Object.freeze({
  minCaressPct: 65,
  minAxes10Pct: 50,
  maxCoreVeto: 0,
  maxDiagDefects: 2,
  maxYataFired: 0,
  requireMimiPass: true,
  requireSobrietyPass: true,
  requireLinkCoherent: true,
});

function tonalBurst(x, sr, { startMs, endMs }) {
  // A sinusoid satisfies d[n-k]+d[n+k] = 2*cos(k*w)*d[n] at EVERY lag.
  // One adjacent pair also fits ordinary resonant speech. Check up to
  // a quarter of the window so each fit keeps at least half the samples.
  if (sr <= 6000) return false;
  const hop = Math.round(sr * 0.005);
  const end = endMs / 5 * hop;
  const limit = 2 * Math.cos(2 * Math.PI * 3000 / sr);
  frame: for (let first = startMs / 5 * hop; first + hop <= end; first += hop) {
    let residual = 0, energy = 0;
    for (let k = 1; k <= hop / 4; k++) {
      let xx = 0, xy = 0, yy = 0;
      for (let i = first + k + 1; i < first + hop - k; i++) {
        const mid = x[i] - x[i - 1];
        const sides = x[i - k] - x[i - k - 1] + x[i + k] - x[i + k - 1];
        xx += mid * mid;
        xy += mid * sides;
        yy += sides * sides;
      }
      if (!xx || (k === 1 && xy >= limit * xx)) continue frame;
      const a = xy / xx;
      // Normalize by the squared norm of the residual filter [1, -a, 1].
      residual += Math.max(0, yy - a * xy) / (2 + a * a);
      energy += xx;
    }
    if (residual < 0.01 * energy) return true; // 20 dB prediction SNR
  }
  return false;
}

export function evaluateUnifiedGate(samples, sampleRate, opts = {}) {
  if (!Number.isInteger(sampleRate) || sampleRate <= 0 || !samples?.length ||
      !samples.every(Number.isFinite)) throw new RangeError("Expected finite PCM and a positive sample rate");

  const cfg = { ...UNIFIED_GATE_DEFAULTS, ...opts };

  const mimi = evaluateMimi01(samples, sampleRate);
  const sobriety = measureVowelSobriety(samples, sampleRate);
  const link = measureCrossBandLink1D(samples, sampleRate);
  const caress = measureAirCaress1D(samples, sampleRate);
  const mirror = evaluateMirror16(samples, sampleRate);
  const yata = evaluateYataEarFalsifiers(samples, sampleRate, { mirrorResult: mirror });
  const flight = measureFlightVowelSvd(samples, sampleRate);

  const mimiPass = !cfg.requireMimiPass || mimi.rules.SOLO.status === "PASS";
  const sobrietyPass = !cfg.requireSobrietyPass || sobriety.status === "SOBER_CRISP";
  const linkPass = !cfg.requireLinkCoherent || link.status === "COHERENT";
  const caressPass = caress.caressScorePct >= cfg.minCaressPct && !caress.electricClickFlag;
  const mirrorCorePass = mirror.coreVetoCount <= cfg.maxCoreVeto;
  const mirrorDiagPass = mirror.diagDefectCount <= cfg.maxDiagDefects;
  const yataItems = yata.falsifiers;
  const yataFiredList = yataItems.filter(x => x.triggered).map(x => x.id);
  const yataPass = yataFiredList.length <= cfg.maxYataFired;
  const axes10Pass = mirror.total10Pct >= cfg.minAxes10Pct;

  const trigMirrors = mirror.mirrors.filter((m) => m.triggered).map((m) => m.id);

  const diagnostics = [
    {
      id: "MIMI_01",
      pass: mimiPass,
      value: `${mimi.rules.SOLO.status} (events=${mimi.rules.SOLO.count}, max=+${mimi.rules.SOLO.maxViolationDb}dB)`,
      threshold: "SOLO=PASS (0 events)",
    },
    {
      id: "VOWEL_SOBRIETY",
      pass: sobrietyPass,
      value: `${sobriety.status} (${sobriety.sobrietyScorePct}%, drift=${sobriety.plateauDriftDb}dB, comb=${sobriety.pharyngealCombDb}dB)`,
      threshold: "SOBER_CRISP (flags=[])",
    },
    {
      id: "CROSS_BAND_LINK_01",
      pass: linkPass,
      value: `${link.status} (diffCos=${link.diffCosine.toFixed(3)}, mad=${link.balanceMadDb}dB)`,
      threshold: "COHERENT",
    },
    {
      id: "AIR_CARESS_1D",
      pass: caressPass,
      value: `${caress.caressScorePct}% (jerk/vel=${caress.jerkToVelRatio}, click=${caress.electricClickFlag})`,
      threshold: `>= ${cfg.minCaressPct}% & no click`,
    },
    {
      id: "MIRROR_31_CORE",
      pass: mirrorCorePass,
      value: `coreVeto=${mirror.coreVetoCount}`,
      threshold: `<= ${cfg.maxCoreVeto}`,
    },
    {
      id: "MIRROR_31_DIAG",
      pass: mirrorDiagPass,
      value: `diagDefect=${mirror.diagDefectCount} [${trigMirrors.join(", ") || "none"}]`,
      threshold: `<= ${cfg.maxDiagDefects}`,
    },
    {
      id: "YATA_EAR_F79_F93",
      pass: yataPass,
      value: `fired=${yataFiredList.length}/${yataItems.length} [${yataFiredList.join(", ") || "none"}]`,
      threshold: `<= ${cfg.maxYataFired}`,
    },
    {
      id: "AXES_10_PHYSIOLOGY",
      pass: axes10Pass,
      value: `${mirror.total10Pct}%`,
      threshold: `>= ${cfg.minAxes10Pct}%`,
    },
  ];

  // Each physical event has a single owner. Yata F94 is the very same
  // measurement as T26. A short release, a high crest or a noisy /s/ alone
  // is not evidence of a cut, an electrical click or a bandpass cliff.
  const inv = mirror.invariants;

  const core = [];
  if (!inv.peak) core.push("No signal");
  if (trigMirrors.includes("C2_RIGID_ZERO_DRIFT")) core.push("C2_RIGID_ZERO_DRIFT");
  // An unvoiced whisper alone is insufficient. Require the high zero-crossing
  // density used by the mirror voicing test across the active signal too.
  if (inv.voicedRatio === 0 && inv.activeZcr >= 0.28)
    core.push("C3_APERIODIC_FLOOD");
  if (inv.cutTailRms >= 0.03) core.push("C5_LOCAL_ABRUPT_TAIL");
  if (inv.peak > 1 || Math.max(inv.clipRatio, inv.flatPeakRatio) > 0.005)
    core.push("C6_CLIP_OR_JUMP_GLITCH");

  const defects = {
    MIMI_01: mimi.rules.SOLO.events.some(e => tonalBurst(samples, sampleRate, e)) ? ["tonal burst"] : [],
    AIR_CARESS_1D: caress.electricClickFlag ? ["isolated step or impulse"] : [],
    MIRROR_31_CORE: core,
    MIRROR_31_DIAG: trigMirrors.filter(id => id === "T10_DEAD_DIGITAL_PAUSE"),
    YATA_EAR_F79_F93: trigMirrors.filter(id => id === "T26_BANDPASS_HISS_SHELF"),
  };
  // Older callers use checks.every(c => c.pass). Preserve that invariant
  // and the original IDs. For an observation-only row, pass means no veto.
  const checks = diagnostics.map(({ id, value }) => {
    const issues = defects[id];
    const unavailable = id === "YATA_EAR_F79_F93" && !inv.hfShelfObservable;
    return {
      id, pass: !issues?.length, value,
      threshold: unavailable ? "unobserved" : issues ? "no physical defect" : "observation only",
      defects: issues ?? [],
    };
  });
  const failedChecks = checks.filter((c) => !c.pass);
  const passed = failedChecks.length === 0;

  return {
    verdict: passed ? "PASS_ALL_GATES" : "REJECT",
    passed,
    // Legacy no-veto count, never a speech quality score.
    passedCount: checks.length - failedChecks.length,
    totalChecks: checks.length,
    failedIds: failedChecks.map((c) => c.id),
    checks,
    observations: {
      diagnostics,
      unobserved: mirror.mirrors.filter(m => m.observed === false).map(m => m.id),
      flightTractSvd90: flight.tractSvd90,
      durationSec: Number((samples.length / sampleRate).toFixed(2)),
      sampleRate,
    },
    raw: { mimi, sobriety, link, caress, mirror, yata, flight },
  };
}

export function formatUnifiedGateReport(res, label = "audio") {
  const lines = [
    `[Unified Gate] ${label} -> ${res.verdict} (physical defects: ${res.checks.flatMap(c => c.defects ?? []).join(", ") || "none"}) | dur=${res.observations.durationSec}s @ ${res.observations.sampleRate}Hz | FlightSVD=${res.observations.flightTractSvd90}`,
  ];
  for (const c of res.checks) {
    const mark = !c.pass ? "FAIL" : c.threshold === "observation only" ? "OBS" :
      c.threshold === "unobserved" ? "N/A" : "PASS";
    lines.push(`  [${mark}] ${c.id.padEnd(19)} : ${c.value}  (${c.defects?.join(", ") || c.threshold})`);
  }
  if (res.observations.unobserved?.length) lines.push("  Unobserved: " + res.observations.unobserved.join(", "));
  return lines.join("\n");
}
